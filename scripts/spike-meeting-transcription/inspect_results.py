"""Inspect quiet WAVE windows, overlaps and per-segment decode latency."""
import argparse
from array import array
import json
from pathlib import Path
import re
import statistics
import wave


def timestamp(value):
    hours, minutes, seconds = value.split(":")
    return (int(hours) * 60 + int(minutes)) * 60 + float(seconds)


def load_segments(directory):
    target = directory / "segments.json"
    if target.exists():
        return json.loads(target.read_text(encoding="utf-8"))
    lines = (directory / "stdout.log").read_text(encoding="utf-8").splitlines()
    pattern = r"^\[([\d:.]+) --> ([\d:.]+)\]\s*(.+)"
    return [[timestamp(match[1]), timestamp(match[2]), match[3]] for line in lines if (match := re.match(pattern, line))]


def inspect(root, name, runs):
    reference = json.loads((root / f"{name}.ref.json").read_text(encoding="utf-8"))
    quiet = []
    with wave.open(str(root / f"{name}.wav"), "rb") as wav:
        rate = wav.getframerate()
        ref_index = 0
        for begin in range(wav.getnframes() // rate):
            samples = array("h", wav.readframes(rate))
            while ref_index < len(reference) and reference[ref_index][1] <= begin:
                ref_index += 1
            if ref_index < len(reference) and reference[ref_index][0] < begin + 1:
                continue
            rms = (sum(sample * sample for sample in samples) / len(samples)) ** .5
            if rms <= 32768 * 10 ** (-45 / 20):
                quiet.append(begin)
    print(f"Quiet, unannotated one-second windows: {len(quiet)}")
    quiet_seconds = set(quiet)
    for run in runs:
        directory = root / run
        segments = load_segments(directory)
        # Short, bounded ASR spans are meaningful here. A 20 s offline chunk
        # has no trustworthy one-second start/end time for the whole result.
        supported = [segment for segment in segments if 0 < segment[1] - segment[0] <= 3]
        hits = [(begin, text.strip()) for begin in quiet for start, end, text in supported
                if text.strip() and min(begin + 1, end) - max(begin, start) >= .5]
        print(run, "short decoded spans:", len(supported), "quiet overlaps:", len(hits), "examples:", hits[:12])
        timing = directory / "times.json"
        if run.startswith("sense-") and timing.exists():
            durations = sorted(value[2] for value in json.loads(timing.read_text(encoding="utf-8")))
            if durations:
                print("decode seconds: median", round(statistics.median(durations), 3),
                      "p95", round(durations[int(.95 * (len(durations) - 1))], 3), "n", len(durations))
            # SenseVoice supplies model token timestamps within each clip.
            # Clip timestamps alone are too coarse to count silence emissions.
            lines = (directory / "stdout.log").read_text(encoding="utf-8").splitlines()
            tokens = []
            for (start, end, _), line in zip(segments, lines, strict=True):
                obj = json.loads(line)
                for token, offset in zip(obj["tokens"], obj["timestamps"], strict=True):
                    if any(char.isalnum() for char in token) and int(start + offset) in quiet_seconds:
                        tokens.append((round(start + offset, 2), token))
            print("tokens in quiet seconds:", len(tokens), "examples:", tokens[:12])


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("root", type=Path)
    args.add_argument("sample")
    args.add_argument("runs", nargs="+")
    params = args.parse_args()
    inspect(params.root, params.sample, params.runs)
