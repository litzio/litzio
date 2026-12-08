"""Windows benchmark. Model inputs are local; child logs are never echoed."""

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys
import tempfile
import time
import unicodedata
import wave

import psutil

ENGINES = ('nano-q4_k', 'nano-q8_0', 'turbo')
CPU_LIMIT = 15
CREATE_SUSPENDED = 0x00000004  # Set CPU affinity before the engine or Node wrapper runs.
SCRIPT = Path(__file__).resolve().parent


def run(command, cwd, threads, timed, wait_idle=False):
    before = [psutil.cpu_percent(interval=1) for _ in range(3)] if timed or wait_idle else []
    while wait_idle and max(before) > CPU_LIMIT:
        time.sleep(5)
        before = [psutil.cpu_percent(interval=1) for _ in range(3)]
    if before and max(before) > CPU_LIMIT:
        return {'before': before, 'accepted': False}, ''
    environment = {**os.environ, 'HF_HUB_OFFLINE': '1', 'TRANSFORMERS_OFFLINE': '1'}
    start = time.perf_counter()
    cpu_times = {}
    peak = tree_peak = 0
    outside = []
    psutil.cpu_percent()
    with tempfile.TemporaryFile(dir=cwd) as log:
        with subprocess.Popen(command, cwd=cwd, stdout=log, stderr=subprocess.STDOUT,
                              stdin=subprocess.DEVNULL, env=environment,
                              creationflags=CREATE_SUSPENDED | subprocess.CREATE_NO_WINDOW) as process:
            child = psutil.Process(process.pid)
            try:
                cores = child.cpu_affinity()
                # Ryzen 5600X enumerates SMT siblings consecutively on this PC.
                child.cpu_affinity((cores[::2] + cores[1::2])[:threads])
                child.nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
                child.resume()
                previous = start
                previous_cpu = 0
                while process.poll() is None:
                    try:
                        tree = [child, *child.children(recursive=True)]
                    except psutil.NoSuchProcess:
                        break
                    resident = 0
                    for member in tree:
                        try:
                            memory = member.memory_info()
                            used = member.cpu_times()
                        except psutil.NoSuchProcess:
                            continue
                        peak = max(peak, memory.peak_wset)
                        resident += memory.rss
                        cpu_times[member.pid] = used.user + used.system
                    tree_peak = max(tree_peak, resident)
                    now = time.perf_counter()
                    busy = psutil.cpu_percent()
                    cpu = sum(cpu_times.values())
                    if now - previous >= .15:
                        own = 100 * (cpu - previous_cpu) / ((now - previous) * psutil.cpu_count())
                        outside.append(max(0, busy - own))
                    previous, previous_cpu = now, cpu
                    time.sleep(.2)
            finally:
                if process.poll() is None:
                    try:
                        descendants = child.children(recursive=True)
                    except psutil.NoSuchProcess:
                        descendants = []
                    for descendant in reversed(descendants):
                        try:
                            descendant.kill()
                        except psutil.NoSuchProcess:
                            pass
                    process.kill()
                status = process.wait()
        seconds = time.perf_counter() - start
        log.seek(0)
        diagnostic = log.read().decode('utf-8', errors='replace')
    other = statistics.mean(outside) if outside else None
    return {'seconds': round(seconds, 2), 'peak_mib': round(peak / 2**20, 1),
            'tree_sample_peak_mib': round(tree_peak / 2**20, 1), 'exit': status,
            'before': before, 'other_cpu_pct': round(other, 1) if other is not None else None,
            'accepted': status == 0 and (not timed or other is not None and other <= CPU_LIMIT)}, diagnostic


def duration(path):
    with wave.open(str(path), 'rb') as audio:
        assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) == (1, 2, 16000)
        return audio.getnframes() / 16000


def prefix(source, target, seconds):
    with wave.open(str(source), 'rb') as audio, wave.open(str(target), 'wb') as clipped:
        clipped.setparams(audio.getparams())
        clipped.writeframes(audio.readframes(int(seconds * audio.getframerate())))


def command(root, engine, audio, work, threads, language, backend, single=False, captions=False):
    base = work / 'output'
    if engine == 'turbo':
        if not single:
            return ['node', str(SCRIPT / 'turbo.mjs'), str(root), str(audio), str(work), str(threads), language]
        return [str(root / 'whisper/Release/whisper-cli.exe'), '-m', str(root / 'turbo.bin'),
                '--vad', '-vm', str(root / 'vad.bin'), '-vsd', '300', '-vmsd', '25', '-vp', '100',
                '-t', str(threads), '-ng', '-l', language, '-bs', '1', '-nf', '-oj', '-of', str(base), '-f', str(audio)]
    build = {'cpu': 'cpu', 'cuda': 'cuda13', 'vulkan': 'vulkan'}[backend]
    device = ['-ng'] if backend == 'cpu' else ['--gpu-backend', backend]
    return [str(root / f'crispasr-windows-x86_64-{build}/crispasr.exe'), '--backend', 'cohere_v2',
            '-m', str(root / (engine + '.gguf')), '-t', str(threads), *device, '-l', language,
            '--transcript-mode', 'verbatim', '-bs', '1', '-ojf', '-pp',
            *(['-osrt', '--split-on-punct', '-ml', '110'] if captions else []),
            '-of', str(base), '-f', str(audio)]


def timeline(rows, length):
    gaps = []
    prev_end = 0
    for lo, hi, _ in sorted(rows):
        if lo - prev_end >= 10:
            gaps.append([round(prev_end, 2), round(lo, 2)])
        prev_end = max(prev_end, hi)
    if length - prev_end >= 10:
        gaps.append([round(prev_end, 2), round(length, 2)])
    return {'count': len(rows), 'last_end': round(prev_end, 2), 'gaps_10s': gaps,
            'reversed_starts': sum(a[0] > b[0] for a, b in zip(rows, rows[1:])),
            'invalid_ranges': sum(not 0 <= lo <= hi <= length + .02 for lo, hi, _ in rows)}


def text_rows(rows):
    return [(row['offsets']['from'] / 1000, row['offsets']['to'] / 1000, row['text'].strip())
            for row in rows if row['text'].strip()]


def measure(args, engine, audio, threads, language, backend='cpu', timed=False, private=None, single=False):
    length = duration(audio)
    workspace = private.parent if private else args.assets
    with tempfile.TemporaryDirectory(dir=workspace, prefix='run-') as scratch:
        work = Path(scratch)
        stats, log = run(command(args.assets, engine, audio, work, threads, language, backend,
                                 single, captions=bool(private) or args.suite == 'long'),
                         work, threads, timed, wait_idle=args.suite in ('long', 'private', 'gpu'))
        if 'exit' in stats and not private:
            log_path = args.assets / f'{audio.stem}-{engine}-{threads}-{language}-{backend}-{int(single)}.log'
            log_path.write_text(log, encoding='utf-8')
        output = work / 'output.json'
        if stats['accepted'] and output.is_file():
            contents = output.read_text(encoding='utf-8', errors='replace')
            stats['replacement_characters'] = contents.count('\ufffd')
            if not private:
                log_path.with_suffix('.json').write_bytes(output.read_bytes())
            data = json.loads(contents)
            raw = data['transcription']
            segments = text_rows(raw)
            words = text_rows([word for segment in raw for word in segment.get('words', [])])
            captions = output.with_suffix('.srt')
            display = (srt_rows(captions) or segments) if captions.is_file() else segments
            normalized = [tokenize(row[2], 'wer') for row in display]
            stats.update(segment_timing=timeline(segments, length),
                         word_timing=timeline(words, length) if words else None,
                         display_timing=timeline(display, length),
                         adjacent_repeats=sum(bool(a) and a == b for a, b in zip(normalized, normalized[1:])),
                         seconds_per_minute=round(stats['seconds'] * 60 / length, 2),
                         progress_events=len(re.findall(r'progress\s*=\s*\d+%', log, re.I)),
                         gpu_reported=bool(re.search(r'backend (?:CUDA|Vulkan)\d|using (?:CUDA|Vulkan)\d', log, re.I)))
            actual = ' '.join(row[2] for row in (display if private else segments))
            if args.suite == 'long':
                reference = json.loads((args.assets / 'long42.ref.json').read_text(encoding='utf-8'))
                intervals = stats['word_timing'] or stats['segment_timing']
                stats.update(wer_pct=score(' '.join(row[2] for row in reference), actual, 'wer'),
                             five_minute_counts=dict(Counter(int(row[0] // 300) for row in (words or segments))),
                             gaps_with_annotation=sum(any(a < hi and b > lo and tokenize(value, 'wer')
                                                          for a, b, value in reference)
                                                      for lo, hi in intervals['gaps_10s']))
            if private:
                with private.open('x', encoding='utf-8') as file:
                    for lo, hi, value in display:
                        file.write(f'[{stamp(lo)} --> {stamp(hi)}] {value}\n')
                characters = tokenize(actual, 'cer')
                names = [unicodedata.name(char, '') for char in characters]
                groups = ('HANGUL', 'LATIN', 'CJK', 'HIRAGANA', 'KATAKANA')
                stats.update(words=len(tokenize(actual, 'wer')), characters=len(characters),
                             scripts_pct={group: round(100 * sum(name.startswith(group) for name in names)
                                                      / len(names), 2) if names else 0 for group in groups})
                if args.reference:
                    reference = read_transcript(args.reference, human=True)
                    stats['service_disagreement_pct'] = score(' '.join(row[2] for row in reference if row[0] < length),
                                                             actual, 'wer')
            return stats, actual
        stats['accepted'] = False
        return stats, ''


def srt_rows(path):
    text = path.read_text(encoding='utf-8-sig')
    pattern = r'^\d+\n(\d\d:[\d:,]+) --> (\d\d:[\d:,]+)\n(.+?)(?=\n\n|\Z)'
    return [(parse_stamp(lo), parse_stamp(hi), ' '.join(value.splitlines()))
            for lo, hi, value in re.findall(pattern, text.strip(), re.M | re.S)]


def public(args):
    for sample, seconds in [('en', 60), ('ko', 90), ('mixed', 90)]:
        prefix(args.assets / f'{sample}.wav', args.assets / f'{sample}-{seconds}.wav', seconds)
    if args.suite in ('speed', 'public'):
        for threads in (4, 6):
            for engine in ENGINES:
                valid = 0
                for attempt in range(1, args.max_attempts + 1):
                    stats, _ = measure(args, engine, args.assets / 'en-60.wav', threads, 'en', timed=True)
                    emit('speed', engine, 'en', threads, 'en', attempt=attempt, **stats)
                    valid += stats['accepted']
                    if valid == 2 or stats.get('exit', 0):
                        break
    if args.suite in ('quality', 'public'):
        for sample, seconds, languages, units in (
            ('en', 60, ('auto', 'en'), ('wer',)), ('ko', 90, ('auto', 'ko'), ('cer',)),
            ('mixed', 90, ('auto', 'ko', 'en'), ('wer', 'cer', 'mer')),
        ):
            if args.sample and args.sample != sample:
                continue
            reference = json.loads((args.assets / f'{sample}.ref.json').read_text(encoding='utf-8'))
            expected = ' '.join(row[2] for row in reference if row[1] <= seconds)
            for engine in ENGINES:
                if args.engine and args.engine != engine:
                    continue
                for language in languages:
                    stats, actual = measure(args, engine, args.assets / f'{sample}-{seconds}.wav', 4, language)
                    if stats['accepted']:
                        stats['error_pct'] = {unit: score(expected, actual, unit) for unit in units}
                    emit('quality', engine, sample, 4, language, **stats)
    if args.suite == 'long':
        for engine, single in [('nano-q4_k', False), ('nano-q8_0', False), ('turbo', True)]:
            if args.engine and args.engine != engine:
                continue
            stats, _ = measure(args, engine, args.assets / 'long42.wav', 4, 'en', single=single)
            emit('long', engine, 'long42', 4, 'en', single=single, **stats)
    if args.suite == 'gpu':
        for backend in ('cuda', 'vulkan'):
            stats, _ = measure(args, 'nano-q4_k', args.assets / 'en-60.wav', 4, 'en', backend)
            emit('gpu', 'nano-q4_k', 'en', 4, 'en', backend=backend, **stats)


def private_run(args):
    out = args.transcripts
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out, prefix='pcm-') as scratch:
        audio = Path(scratch) / 'audio.wav'
        ffmpeg = args.assets / 'ffmpeg.exe'
        subprocess.run([str(ffmpeg), '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
                        '-i', str(args.input), '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', str(audio)],
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        for engine in ENGINES:
            if args.engine and args.engine != engine:
                continue
            target = out / f'{args.label}-{engine}-cpu4-{args.language}.txt'
            stats, _ = measure(args, engine, audio, 4, args.language, private=target)
            emit('private', engine, args.label, 4, args.language, duration=round(duration(audio), 2), **stats)


def emit(suite, engine, sample, threads, language, **stats):
    print(json.dumps(dict(suite=suite, engine=engine, sample=sample, threads=threads, language=language, **stats)),
          flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=lambda value: Path(value).resolve())
    parser.add_argument('suite', choices=('public', 'speed', 'quality', 'long', 'gpu', 'private'))
    parser.add_argument('--input', type=Path)
    parser.add_argument('--transcripts', type=Path)
    parser.add_argument('--label')
    parser.add_argument('--language', choices=('auto', 'en', 'ko'))
    parser.add_argument('--reference', type=Path)
    parser.add_argument('--max-attempts', type=int, default=24)
    parser.add_argument('--sample', choices=('en', 'ko', 'mixed'), help='Limit the quality matrix')
    parser.add_argument('--engine', choices=ENGINES, help='Limit a quality, long or private matrix')
    args = parser.parse_args()
    sys.path.insert(0, str(args.assets))
    from previous_measure import parse_stamp, read_transcript, score, stamp, tokenize

    if args.suite == 'private':
        if not (args.input and args.transcripts and args.language and re.fullmatch(r'[a-zA-Z0-9_-]+', args.label or '')):
            parser.error('private requires --input, --transcripts, --label and --language')
        try:
            private_run(args)
        except Exception as error:
            sys.exit(f'Private measurement stopped: {type(error).__name__}')
    else:
        public(args)
