import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [assets, audio, output, threads, language] = process.argv.slice(2);
const plugin = join(assets, 'plugins', 'plugins', 'meeting-notes', 'transcribe.mjs');
const { transcribe } = await import(pathToFileURL(plugin));
const release = join(assets, 'whisper', 'Release');
const engine = {
  exe: join(release, 'whisper-cli.exe'),
  vadExe: join(release, 'whisper-vad-speech-segments.exe'),
  model: join(assets, 'turbo.bin'),
  vad: join(assets, 'vad.bin'),
};

try {
  const result = await transcribe(audio, output, engine, language,
    new AbortController().signal, () => {}, { threads: async () => Number(threads) });
  await writeFile(join(output, 'output.json'), JSON.stringify({ transcription: result.segments.map(segment => ({
    offsets: { from: segment.from, to: segment.to }, text: segment.text,
  })) }));
} catch {
  // The benchmark must never print diagnostic data from a private child.
  process.exitCode = 1;
}
