"""Prepare temporary WAVs and timed references from the three public corpora."""
import argparse
from array import array
from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
from urllib.request import urlopen
import wave
from xml.etree import ElementTree as ET
from zipfile import ZipFile

RATE = 16000


def read_wave(source, limit=None):
    with wave.open(source, "rb") as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) == (RATE, 1, 2)
        return wav.readframes(wav.getnframes() if limit is None else limit * RATE)


def save(root, name, pcm, reference):
    with wave.open(str(root / f"{name}.wav"), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(pcm)
    (root / f"{name}.ref.json").write_text(json.dumps(sorted(reference), ensure_ascii=False), encoding="utf-8")
    print(name, round(len(pcm) / (2 * RATE), 2), len(reference), flush=True)


def ami(root, name, pcm, meeting, limit):
    pcm = pcm[:2 * RATE * limit]
    reference = []
    with ZipFile(root / "ami.zip") as archive:
        for filename in sorted(archive.namelist()):
            if not filename.startswith(f"words/{meeting}.") or not filename.endswith(".words.xml"):
                continue
            doc = ET.fromstring(archive.read(filename))
            for word in doc.findall("w"):
                if word.text and word.get("starttime") and word.get("endtime"):
                    start, end = float(word.get("starttime")), float(word.get("endtime"))
                    if end <= len(pcm) / (2 * RATE):
                        reference.append([start, end, word.text])
    save(root, name, pcm, reference)


def ami_pair(root):
    # OpenSLR's tarballs start with the headset channels and the array
    # channel of EN2001a respectively. Only the first 600 seconds are scored.
    meeting = "EN2001a"
    data_size = 600 * 2 * RATE + 4096
    buffers = []
    with tarfile.open(root / "ami-headset-5ch-prefix.tar.gz", "r|gz") as archive:
        for member in archive:
            if member.name.startswith(meeting + "/audio/" + meeting + ".Headset-"):
                buffers.append(array("h", read_wave(io.BytesIO(archive.extractfile(member).read(data_size)), 600)))
                if len(buffers) == 5:
                    break
    if len(buffers) != 5 or any(len(buffer) != 600 * RATE for buffer in buffers):
        raise RuntimeError("Missing a headset channel")
    mix = array("h", (sum(samples) // len(buffers) for samples in zip(*buffers))).tobytes()
    with tarfile.open(root / "ami-array-prefix.tar.gz", "r|gz") as archive:
        for member in archive:
            if member.name == f"{meeting}/audio/{meeting}.Array1-01.wav":
                far = read_wave(io.BytesIO(archive.extractfile(member).read(data_size)), 600)
                break
        else:
            raise RuntimeError("Missing the array channel")
    ami(root, "near", mix, meeting, 600)
    ami(root, "far", far, meeting, 600)


def korean(root):
    repo = "https://huggingface.co/datasets/MagicHub/korean-conversational-speech-corpus"
    revision = "364fb908b14b9e8383ef6bf9f7ebf5088ffddaf3"
    names = ["A0051_S0001_0_G0101", "A0051_S0001_0_G0102"]
    # Each channel is separately transcribed. Combine successive annotated
    # turns, with their original within-turn timing and a fixed artificial gap.
    tasks = [(name, ext, folder) for name in names for ext, folder in (("wav", "WAV"), ("txt", "TXT"))]

    def download(task):
        name, ext, folder = task
        target = root / f"{name}.{ext}"
        if not target.exists():
            with urlopen(f"{repo}/resolve/{revision}/{folder}/{name}.{ext}", timeout=90) as response:
                target.write_bytes(response.read())

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(download, tasks))
    pcm = bytearray()
    reference = []
    used = []
    for name in names:
        channel = read_wave(str(root / f"{name}.wav"))
        used.append(name)
        for line in (root / f"{name}.txt").read_text(encoding="utf-8-sig").splitlines():
            match = re.fullmatch(r"\[(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)\]\s+\S+\s+\S+\s+(.*)", line)
            if not match:
                continue
            start, end = map(float, match.groups()[:2])
            sentence = re.sub(r"\[[^\]]*\]|\+", "", match[3]).strip()
            if not sentence or not 0 < end - start <= 25:
                continue
            offset = len(pcm) / (2 * RATE)
            frames = channel[int(start * RATE) * 2:int(end * RATE) * 2]
            if not frames:
                continue
            reference.append([offset, offset + len(frames) / (2 * RATE), sentence])
            pcm.extend(frames)
            pcm.extend(bytes(RATE // 2))
            if len(pcm) >= 600 * 2 * RATE:
                save(root, "ko", pcm, reference)
                print("KCSC revision and channels:", revision, ", ".join(used))
                return
    raise RuntimeError("KCSC sample is shorter than 10 minutes")


def hike(root):
    import pyarrow.parquet as parquet

    pcm = bytearray()
    reference = []
    ids = []
    parquet_file = parquet.ParquetFile(root / "hike.parquet")
    for batch in parquet_file.iter_batches(batch_size=16, columns=["audio", "text", "sample_id"]):
        for row in batch.to_pylist():
            source = row["audio"]["bytes"]
            try:
                frames = read_wave(io.BytesIO(source))
            except (wave.Error, AssertionError):
                frames = subprocess.run(
                    [str(root / "ffmpeg.exe"), "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
                     "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
                    input=source, capture_output=True, check=True).stdout
            offset = len(pcm) / (2 * RATE)
            reference.append([offset, offset + len(frames) / (2 * RATE), row["text"]])
            ids.append(row["sample_id"])
            pcm.extend(frames)
            pcm.extend(bytes(RATE))
            if len(pcm) >= 600 * 2 * RATE:
                save(root, "mixed", pcm, reference)
                (root / "hike-ids.json").write_text(json.dumps(ids), encoding="utf-8")
                return


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("corpus", choices=["en", "far", "ko", "mixed"])
    args = parser.parse_args()
    if args.corpus == "en":
        ami(args.root, "en", read_wave(str(args.root / "ami-mirror.wav")), "ES2004a", 600)
        ami(args.root, "long", read_wave(str(args.root / "ami-mirror-long.wav")), "ES2004b", 3600)
    elif args.corpus == "far":
        ami_pair(args.root)
    elif args.corpus == "ko":
        korean(args.root)
    else:
        hike(args.root)
