"""Serial Windows CPU ASR measurements. Only the measurement harness uses Python."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import threading
import time
import unicodedata
import wave

import psutil
from rapidfuzz.distance import Levenshtein


def tokens(text, sample):
    text = unicodedata.normalize("NFKC", text).casefold()
    if sample == "ko":
        return [char for char in text if char.isalnum()]
    text = re.sub(r"['’]", "", text)
    if sample == "mixed":
        return re.findall(r"[가-힣]|[a-z0-9]+", text)
    return re.findall(r"[^\W_]+", text)


def seconds(stamp):
    hours, minutes, secs = stamp.replace(",", ".").split(":")
    return 3600 * int(hours) + 60 * int(minutes) + float(secs)


def chunk_ranges(root, source, duration, threads, vad):
    if vad:
        command = [str(root / "whisper/Release/whisper-vad-speech-segments.exe"), "-f", str(source),
                   "-vm", str(root / "vad.bin"), "-t", str(threads), "--vad-min-silence-duration-ms", "300",
                   "-vmsd", "20", "-vp", "100"]
        detected = subprocess.run(command, capture_output=True, check=True, text=True, encoding="utf-8", errors="replace")
        return [(float(begin) / 100, float(end) / 100) for begin, end in
                re.findall(r"start = ([\d.]+), end = ([\d.]+)", detected.stdout)]
    return [(begin, min(begin + 20, duration)) for begin in range(0, int(duration + .999), 20)]


def chunks(source, run, ranges):
    parts = []
    with wave.open(str(source), "rb") as wav:
        rate = wav.getframerate()
        for index, (start, end) in enumerate(ranges):
            begin = int(start * rate)
            wav.setpos(begin)
            part = run / f"{index:04d}.wav"
            with wave.open(str(part), "wb") as out:
                out.setparams(wav.getparams())
                out.writeframes(wav.readframes(int(end * rate) - begin))
            parts.append(part)
    return parts


def measure(root, model, sample, threads, modes):
    vad = "vad" in modes
    label = "-".join([model, sample, str(threads), *modes])
    run = root / label
    run.mkdir(exist_ok=True)
    source = root / f"{sample}.wav"
    limit = next((int(mode[:-1]) for mode in modes if mode.endswith("s")), None)
    if limit is not None:
        extract = run / "input.wav"
        with wave.open(str(source), "rb") as wav, wave.open(str(extract), "wb") as out:
            out.setparams(wav.getparams())
            out.writeframes(wav.readframes(limit * wav.getframerate()))
        source = extract
    with wave.open(str(source), "rb") as wav:
        duration = wav.getnframes() / wav.getframerate()
    language = {"ko": "ko", "mixed": "auto"}.get(sample, "en")
    whisper = model not in {"sense", "sense-cli", "qwen"}
    preprocessing = 0
    if whisper:
        # A single greedy pass keeps the comparison reproducible.
        command = [str(root / "whisper/Release/whisper-cli.exe"), "-ng", "-p", "1",
                   "-t", str(threads), "-m", str(root / f"{model}.bin"), "-l", language,
                   "-bs", "1", "-bo", "1", "-nf", "-oj", "-of", str(run / "transcript")]
        if "carry" not in modes:
            command += ["-mc", "0"]
        audio_context = next((mode[3:] for mode in modes if mode.startswith("ctx")), None)
        if audio_context:
            command += ["-ac", audio_context]
        if vad:
            command += ["--vad", "-vm", str(root / "vad.bin"), "-vsd", "300", "-vmsd", "25", "-vp", "100"]
        command += [str(source)]
    else:
        preprocessing_start = time.perf_counter()
        ranges = chunk_ranges(root, source, duration, threads, vad)
        model_dir = next(root.glob("sherpa-onnx-qwen3-asr-*-int8-*" if model == "qwen" else "sherpa-onnx-sense-voice-*-int8-*"))
        if model in {"sense-cli", "qwen"}:
            executable = next(root.glob("sherpa-onnx-v2*/bin/sherpa-onnx-offline.exe"))
            command = [str(executable), "--provider=cpu", f"--num-threads={threads}"]
            if model == "qwen":
                command += [f"--qwen3-asr-{key}={model_dir / filename}" for key, filename in (
                    ("conv-frontend", "conv_frontend.onnx"), ("encoder", "encoder.int8.onnx"),
                    ("decoder", "decoder.int8.onnx"), ("tokenizer", "tokenizer"))]
            else:
                command += [f"--sense-voice-model={model_dir / 'model.int8.onnx'}",
                            f"--tokens={model_dir / 'tokens.txt'}", f"--sense-voice-language={language}"]
        else:
            command = ["node", str(Path(__file__).with_name("sense.cjs").resolve()), str(root), str(model_dir),
                       language, str(threads)]
        files = [str(part) for part in chunks(source, run, ranges)]
        if model in {"sense-cli", "qwen"}:
            command += files
        else:
            manifest = run / "inputs.json"
            manifest.write_text(json.dumps(files), encoding="utf-8")
            command.append(str(manifest))
        preprocessing = time.perf_counter() - preprocessing_start
    start = time.perf_counter()
    peak = 0
    first = None
    segments = []
    times = []
    with (run / "stderr.log").open("wb") as err, (run / "stdout.log").open("wb", buffering=0) as log:
        with subprocess.Popen(command, cwd=run, stdout=subprocess.PIPE, stderr=err, env=os.environ) as proc:
            process = psutil.Process(proc.pid)
            try:
                available = process.cpu_affinity()
                # Prefer separate physical cores first on the measured Zen 3 PC.
                process.cpu_affinity((available[::2] + available[1::2])[:threads])
            except psutil.NoSuchProcess:
                pass
            stopped = threading.Event()

            def memory():
                nonlocal peak
                while not stopped.is_set():
                    try:
                        info = process.memory_info()
                        peak = max(peak, info.peak_wset)
                    except psutil.NoSuchProcess:
                        break
                    stopped.wait(.05)

            monitor = threading.Thread(target=memory)
            monitor.start()
            try:
                for line in proc.stdout:
                    log.write(line)
                    value = line.decode("utf-8", errors="replace").strip()
                    match = re.match(r"^\[([\d:.,]+) --> ([\d:.,]+)\]\s*(.+)", value)
                    if whisper and match:
                        elapsed = time.perf_counter() - start
                        if first is None:
                            first = elapsed
                        times.append([seconds(match[1]), seconds(match[2]), elapsed])
                    if not whisper and value.startswith("{"):
                        obj = json.loads(value)
                        if first is None:
                            first = time.perf_counter() - start
                        left, right = ranges[len(segments)]
                        segments.append([left, right, obj["text"]])
                        if "decodeSeconds" in obj:
                            times.append([left, right, obj["decodeSeconds"]])
                if proc.wait():
                    raise RuntimeError(f"{label} failed, see stderr.log")
            finally:
                stopped.set()
                monitor.join()
    elapsed = time.perf_counter() - start
    replaced_characters = 0
    if whisper:
        transcript = (run / "transcript.json").read_text(encoding="utf-8", errors="replace")
        replaced_characters = transcript.count("\ufffd")
        obj = json.loads(transcript)
        segments = [[s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000, s["text"]] for s in obj["transcription"]]
    if not segments:
        raise RuntimeError(f"{label}: no transcription was parsed")
    reference = json.loads((root / f"{sample}.ref.json").read_text(encoding="utf-8"))
    expected = tokens(" ".join(entry[2] for entry in reference if entry[1] <= duration), sample)
    actual = tokens(" ".join(entry[2] for entry in segments), sample)
    errors = Levenshtein.distance(expected, actual)
    result = dict(run=label, duration=duration, seconds=elapsed + preprocessing,
                  preprocess_seconds=preprocessing, secs_per_minute=60 * (elapsed + preprocessing) / duration,
                  peak_mib=peak / 2**20, first_seconds=first + preprocessing if first is not None else None,
                  reference=len(expected), errors=errors,
                  error_pct=100 * errors / len(expected), replaced_characters=replaced_characters)
    for name, data in (("segments", segments), ("times", times), ("result", result)):
        (run / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("runs", nargs="+", help="model:sample:threads[:vad][:carry][:120s][:ctx512]")
    args = parser.parse_args()
    for spec in args.runs:
        model, sample, threads, *mode = spec.split(":")
        if any(value not in {"vad", "carry"} and not re.fullmatch(r"[1-9]\d*s|ctx[1-9]\d*", value) for value in mode):
            parser.error(f"Unknown measurement mode: {mode}")
        measure(args.root.resolve(), model, sample, int(threads), mode)
