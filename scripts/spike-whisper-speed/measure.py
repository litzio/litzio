"""Offline transcription benchmarks. Only the measurement harness needs Python."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import unicodedata
import wave

import psutil
from rapidfuzz.distance import Levenshtein


MODELS = {
    "turbo-q5": "turbo.bin",
    "turbo-q8": "turbo-q8.bin",
    "turbo-f16": "turbo-f16.bin",
    "medium-q5": "medium-q5.bin",
    "small-q5": "small-q5.bin",
    "distil-f16": "distil-f16.bin",
    "turbo-q5-vad": "turbo.bin",
}
LANGUAGES = {"en": "en", "ko": "ko", "mixed": "auto", "A": "en", "B": "ko"}
CPU_LIMIT = 15.0


def tokenize(text, unit):
    text = unicodedata.normalize("NFKC", text).casefold()
    if unit == "cer":
        return [char for char in text if char.isalnum()]
    text = re.sub(r"['’]", "", text)
    if unit == "mer":
        return re.findall(r"[가-힣]|[a-z0-9]+", text)
    return re.findall(r"[^\W_]+", text)


def score(expected, actual, unit):
    reference = tokenize(expected, unit)
    if not reference:
        return None
    return round(100 * Levenshtein.distance(reference, tokenize(actual, unit)) / len(reference), 2)


def read_wav(path, limit, part_length):
    with wave.open(str(path), "rb") as source:
        rate = source.getframerate()
        frames = min(source.getnframes(), limit * rate) if limit else source.getnframes()
        params = source.getparams()
        parts = []
        for offset in range(0, frames, (part_length or max(1, frames)) * rate):
            count = min(frames - offset, (part_length or frames) * rate)
            parts.append((offset / rate, count / rate, params, source.readframes(count)))
    return frames / rate, parts


def stamp(value):
    milliseconds = round(value * 1000)
    return f"{milliseconds // 3600000:02d}:{milliseconds // 60000 % 60:02d}:{milliseconds // 1000 % 60:02d}.{milliseconds % 1000:03d}"


def parse_stamp(value):
    hours, minutes, seconds = value.replace(",", ".").split(":")
    return 3600 * int(hours) + 60 * int(minutes) + float(seconds)


def read_transcript(path, human=False):
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    line = re.compile(r"^\[?([\d]{2}:[\d]{2}:[\d]{2}[.,][\d]+)\s*-->\s*"
                      r"([\d]{2}:[\d]{2}:[\d]{2}[.,][\d]+)\]?\s+(.+)$", re.M)
    ranges = [(parse_stamp(a), parse_stamp(b), s) for a, b, s in line.findall(text)]
    if ranges:
        return ranges
    if human:
        headers = list(re.finditer(r"^.{6}(\d{1,2}):(\d{2})[ \t]*$", text, re.M))
        return [(60 * int(header[1]) + int(header[2]), None,
                 text[header.end():headers[i + 1].start() if i + 1 < len(headers) else len(text)].strip())
                for i, header in enumerate(headers)]
    return [(60 * int(minutes) + int(seconds), None, value)
            for minutes, seconds, value in re.findall(r"^\[(\d{1,2}):(\d{2})\][ \t]*(.+)$", text, re.M)]


def cpu_run(command, threads, timed, quiet=False):
    before = [psutil.cpu_percent(interval=1) for _ in range(3)] if timed else []
    if before and max(before) > CPU_LIMIT:
        return None, {"accepted": False, "before_cpu_pct": before}

    start = time.perf_counter()
    peak = cpu = 0
    outside = []
    last_elapsed = last_cpu = 0
    psutil.cpu_percent()
    environment = dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        with subprocess.Popen(command, stdout=stdout, stderr=stderr, env=environment) as process:
            child = psutil.Process(process.pid)
            try:
                available = child.cpu_affinity()
                # Zen 3 Windows enumerates the two SMT siblings consecutively.
                child.cpu_affinity((available[::2] + available[1::2])[:threads])
                if quiet:
                    child.nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
                while True:
                    try:
                        peak = max(peak, child.memory_info().peak_wset)
                        times = child.cpu_times()
                        cpu = times.user + times.system
                    except psutil.NoSuchProcess:
                        break
                    elapsed = time.perf_counter() - start
                    busy = psutil.cpu_percent()
                    if elapsed - last_elapsed >= 0.2:
                        own = 100 * (cpu - last_cpu) / ((elapsed - last_elapsed) * psutil.cpu_count())
                        outside.append(max(0, busy - own))
                    last_elapsed, last_cpu = elapsed, cpu
                    if process.poll() is not None:
                        break
                    time.sleep(0.25)
            finally:
                if process.poll() is None:
                    process.kill()
                status = process.wait()
        elapsed = time.perf_counter() - start
        stdout.seek(0)
        stderr.seek(0)
        output = stdout.read().decode("utf-8", errors="replace")
        diagnostic = stderr.read().decode("utf-8", errors="replace")
    if status:
        raise RuntimeError(f"engine exited with code {status}")
    other = sum(outside) / len(outside) if outside else 0
    return (output, diagnostic), {
        "accepted": not timed or other <= CPU_LIMIT,
        "seconds": round(elapsed, 2),
        "peak_mib": round(peak / 2**20, 1),
        "process_cpu_pct_of_machine": round(100 * cpu / elapsed / psutil.cpu_count(), 1),
        "before_cpu_pct": before,
        "other_cpu_mean_pct": round(other, 1),
    }


def engine_command(root, model, language, threads, waves, output, cli):
    if model == "onnx-int8":
        executable = next(root.glob("sherpa-onnx-v*/bin/sherpa-onnx-offline.exe"))
        args = [f"--whisper-encoder={root / 'turbo-encoder.int8.onnx'}",
                f"--whisper-decoder={root / 'turbo-decoder.int8.onnx'}",
                f"--tokens={root / 'turbo-tokens.txt'}", "--provider=cpu",
                f"--num-threads={threads}", f"--whisper-language={'' if language == 'auto' else language}"]
    elif model == "ct2-int8":
        executable = next(root.glob("ct2/**/faster-whisper-xxl.exe"))
        args = ["--model", "turbo", "--model_dir", str(root), "--device", "cpu", "--compute_type", "int8",
                "--threads", str(threads), "--beam_size", "1", "--best_of", "1",
                "--output_format", "srt", "--output_dir", str(output.parent),
                "--standard", "--vad_filter", "False", "--condition_on_previous_text", "False",
                "--temperature_increment_on_fallback", "None"]
        if language != "auto":
            args += ["--language", language]
    else:
        executable = cli or root / "whisper/Release/whisper-cli.exe"
        args = ["-p", "1", "-t", str(threads), "-m", str(root / MODELS[model]), "-l", language,
                "-bs", "1", "-bo", "1", "-nf", "-mc", "0", "-oj", "-of", str(output)]
        if not cli:
            args += ["-ng"]
        if model == "turbo-q5-vad":
            args += ["--vad", "-vm", str(root / "vad.bin"), "-vsd", "300", "-vmsd", "25", "-vp", "100"]
    return [str(executable), *args, *map(str, waves)]


@contextmanager
def run_directory():
    folder = Path(tempfile.mkdtemp(prefix="asr-measure-"))
    try:
        yield folder
    finally:
        for file in folder.iterdir():
            if file.is_file():
                file.unlink()
        folder.rmdir()


def transcribe(root, source, model, sample, threads, limit, timed, cli=None):
    duration, parts = read_wav(source, limit, 25 if model == "onnx-int8" else None)
    with run_directory() as run:
        paths = []
        for index, (_, _, params, data) in enumerate(parts):
            path = run / f"audio-{index:04}.wav"
            with wave.open(str(path), "wb") as wav:
                wav.setparams(params)
                wav.writeframes(data)
            paths.append(path)
        output = run / "output"
        logs, stats = cpu_run(engine_command(root, model, LANGUAGES[sample], threads, paths, output, cli),
                              threads, timed, sample in {"A", "B"})
        if logs is None:
            return duration, [], stats
        stdout, stderr = logs
        if model == "onnx-int8":
            results = re.findall(r'^\s*(\{.*"text".*\})\s*$', stdout + "\n" + stderr, re.M)
            if len(results) != len(parts):
                raise RuntimeError("unexpected ONNX result count")
            segments = [(offset, offset + length, json.loads(result)["text"])
                        for (offset, length, _, _), result in zip(parts, results)]
        elif model == "ct2-int8":
            path = run / "audio-0000.srt"
            if not path.is_file():
                raise RuntimeError("CTranslate2 did not produce SRT")
            srt = path.read_text(encoding="utf-8-sig")
            segments = []
            for match in re.finditer(r"(\d\d:[\d:,]+) --> (\d\d:[\d:,]+)\n([^\n]+(?:\n(?!\n)[^\n]+)*)", srt):
                segments.append((parse_stamp(match[1]), parse_stamp(match[2]), match[3].replace("\n", " ")))
        else:
            data = output.with_suffix(".json").read_text(encoding="utf-8", errors="replace")
            stats["replacement_characters"] = data.count("\ufffd")
            segments = [(s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000, s["text"])
                        for s in json.loads(data)["transcription"]]
        if not segments:
            raise RuntimeError("no segments parsed")
        stats["gpu_backend"] = "vulkan" if re.search(r"using Vulkan\d+ backend", stderr, re.I) else None
    stats["seconds_per_minute"] = round(60 * stats["seconds"] / duration, 2)
    return duration, segments, stats


def summarize(segments, duration):
    previous_end = 0
    longest_gap = 0
    gaps = 0
    repeats = 0
    previous_words = []
    for start, end, text in segments:
        words = tokenize(text, "wer")
        if not words:
            continue
        gap = start - previous_end
        longest_gap = max(gap, longest_gap)
        gaps += gap >= 10
        repeats += words == previous_words
        previous_words = words
        previous_end = max(previous_end, end)
    tail_gap = duration - previous_end
    return {
        "segments": len(segments),
        "gaps_at_least_10s": gaps + (tail_gap >= 10),
        "longest_gap_s": round(max(tail_gap, longest_gap), 2),
        "adjacent_identical_segments": repeats,
    }


def interval_counts(segments, begin, end, contained=False):
    # Legacy outputs only have onsets. Use full containment when both ends are available.
    text = " ".join(text for start, stop, text in segments
                    if begin <= start < end and (not contained or (stop is not None and start < stop <= end)))
    return {"chars": len(tokenize(text, "cer")), "words": len(tokenize(text, "wer"))}


def private_metrics(args, duration, segments):
    unit = "wer" if args.sample == "A" else "cer"
    result = summarize(segments, duration)
    end = min(duration, args.compare_seconds or duration)

    def before(sequence, bound):
        return " ".join(text for start, _, text in sequence if start < bound)

    if args.baseline:
        baseline = read_transcript(args.baseline)
        result[f"baseline_{unit}_pct"] = score(before(baseline, end), before(segments, end), unit)
        if args.sample == "A" and end >= 654:
            result["baseline_interval_626_654"] = interval_counts(baseline, 626, 654)
        if end >= 1200:
            for key, seq in (("baseline", baseline), ("new", segments)):
                rows = [(start, tokenize(text, "wer")) for start, _, text in seq if start < 1200]
                rows = [(start, words) for start, words in rows if words]
                pairs = list(zip(rows, rows[1:]))
                result[f"{key}_first_1200s"] = {
                    "onset_gaps_at_least_10s": sum(right[0] - left[0] >= 10 for left, right in pairs),
                    "adjacent_identical_segments": sum(left[1] == right[1] for left, right in pairs),
                    "single_word_segments_1170_1200": sum(
                        len(words) == 1 for start, words in rows if start >= 1170),
                }
    if args.reference:
        reference = read_transcript(args.reference, human=True)
        result[f"human_reference_{unit}_pct"] = score(before(reference, duration), before(segments, duration), unit)
        if args.baseline:
            expected = before(reference, end)
            result[f"common_prefix_human_reference_{unit}_pct"] = score(expected, before(segments, end), unit)
            result[f"common_prefix_baseline_human_reference_{unit}_pct"] = score(expected, before(baseline, end), unit)
    if args.sample == "A" and duration >= 654:
        result["interval_626_654"] = interval_counts(segments, 626, 654)
        result["contained_interval_626_654"] = interval_counts(segments, 626, 654, contained=True)
    return result


def write_private(args, target, duration, segments):
    with target.open("x", encoding="utf-8") as file:
        for start, end, text in segments:
            file.write(f"[{stamp(start)} --> {stamp(end)}] {text.strip()}\n")
    with (args.transcripts / "README.txt").open("a+b") as file:
        if file.tell():
            file.seek(-1, os.SEEK_END)
            if file.read(1) != b"\n":
                file.write(b"\n")
        file.write(f"{target.name} | {args.model} | {args.threads} threads | {duration:.2f} s\n".encode())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("model", choices=[*MODELS, "onnx-int8", "ct2-int8"])
    parser.add_argument("sample", choices=LANGUAGES)
    parser.add_argument("threads", type=int, choices=(4, 8))
    parser.add_argument("--seconds", type=int, default=0)
    parser.add_argument("--repeats", type=int, default=1)
    parser.add_argument("--max-attempts", type=int, help="Retry rejected runs until the requested sample count")
    parser.add_argument("--timed", action="store_true")
    parser.add_argument("--cli", type=Path, help="Vulkan smoke test on a public sample")
    parser.add_argument("--private-wav", type=Path)
    parser.add_argument("--transcripts", type=Path)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--reference", type=Path)
    parser.add_argument("--compare-seconds", type=int)
    args = parser.parse_args()
    private = args.sample in {"A", "B"}
    if private and (not args.private_wav or not args.transcripts or args.threads != 4
                    or args.cli or args.repeats != 1 or args.model not in MODELS):
        parser.error("private runs require a local input and output, 4 threads, and stock whisper.cpp")
    if not private and args.private_wav:
        parser.error("use A/B for private runs")
    if private:
        suffix = f"{args.seconds}s" if args.seconds else "full"
        target = args.transcripts / f"{args.sample}-{args.model}-{suffix}.txt"
        if not args.transcripts.is_dir() or target.exists():
            parser.error("private output directory must exist and transcript must be new")
    accepted = 0
    for attempt in range(args.max_attempts or args.repeats):
        duration, segments, stats = transcribe(args.root, args.private_wav or args.root / f"{args.sample}.wav",
                                                args.model, args.sample, args.threads, args.seconds,
                                                args.timed, args.cli)
        stats.update(model=args.model, sample=args.sample, threads=args.threads, attempt=attempt + 1,
                     input_seconds=duration)
        if segments and private:
            stats.update(private_metrics(args, duration, segments))
            write_private(args, target, duration, segments)
        elif segments:
            reference = json.loads((args.root / f"{args.sample}.ref.json").read_text(encoding="utf-8"))
            expected = " ".join(text for _, stop, text in reference if stop <= duration)
            actual = " ".join(text for _, _, text in segments)
            unit = {"en": "wer", "ko": "cer", "mixed": "mer"}[args.sample]
            stats.update(error_pct=score(expected, actual, unit), unit=unit,
                         cer_pct=score(expected, actual, "cer"), wer_pct=score(expected, actual, "wer"))
        print(json.dumps(stats), flush=True)
        accepted += stats["accepted"]
        if accepted == args.repeats:
            return
        if not stats["accepted"]:
            time.sleep(5)
    if accepted != args.repeats:
        parser.exit(2, "Insufficient accepted runs\n")


if __name__ == "__main__":
    main()
