import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

const assets = resolve(process.argv[2]);
const executable = join(assets, 'crispasr-windows-x86_64-cpu', 'crispasr.exe');
const options = { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  env: { ...process.env, PATH: `${assets}${delimiter}${process.env.PATH}` } };
const args = ['--backend', 'cohere_v2', '-m', join(assets, 'nano-q4_k.gguf'), '-ng', '-t', '4', '-l', 'en'];
const long = join(assets, 'long42.wav');

if (process.argv[3] === 'wrapper') {
  const engine = spawn(executable, [...args, '-f', long], options);
  const closed = once(engine, 'close');
  await once(engine, 'spawn');
  console.log(engine.pid);
  await closed;
  process.exit();
}

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

const engine = spawn(executable, [...args, '-f', long], options);
const engineClosed = once(engine, 'close');
await once(engine, 'spawn');
await setTimeout(500);
const wasRunning = running(engine.pid);
engine.kill();
await engineClosed;
console.log(JSON.stringify({ directCancel: { wasRunning, survives: running(engine.pid) } }));

const wrapper = spawn(process.execPath, [fileURLToPath(import.meta.url), assets, 'wrapper'], options);
const wrapperClosed = once(wrapper, 'close');
const [data] = await Promise.race([
  once(wrapper.stdout, 'data'),
  wrapperClosed.then(() => { throw new Error('Wrapper exited before reporting the engine PID'); }),
]);
const enginePid = Number(data.toString().trim());
try {
  if (!Number.isInteger(enginePid) || enginePid < 1) throw new Error('Missing engine PID');
  await setTimeout(500);
  if (!running(enginePid)) throw new Error('Engine exited before the forced wrapper termination');
  wrapper.kill('SIGKILL');
  await wrapperClosed;
  await setTimeout(300);
  console.log(JSON.stringify({ forcedWrapperExit: { engineWasRunning: true, engineSurvives: running(enginePid) } }));
} finally {
  if (wrapper.exitCode === null && wrapper.signalCode === null) wrapper.kill();
  if (Number.isInteger(enginePid) && enginePid > 0 && running(enginePid)) {
    process.kill(enginePid);
    for (let poll = 0; poll < 30 && running(enginePid); poll++) await setTimeout(100);
    if (running(enginePid)) throw new Error(`Probe engine still running (${enginePid})`);
  }
}

const directory = await mkdtemp(join(assets, 'formats-'));
try {
  for (const [extension, audioArgs] of [
    ['wav', ['-c:a', 'pcm_s16le']], ['mp3', ['-c:a', 'libmp3lame']], ['m4a', ['-c:a', 'aac']],
  ]) {
    const audio = join(directory, `input.${extension}`);
    const ffmpeg = spawn(join(assets, 'ffmpeg.exe'), [
      '-nostdin', '-loglevel', 'error', '-i', join(assets, 'en.wav'),
      '-ss', '10', '-t', '12', '-ac', '2', '-ar', '48000', ...audioArgs, audio,
    ], options);
    const [prepared] = await once(ffmpeg, 'close');
    if (prepared) throw new Error(`Could not prepare ${extension}`);
    const base = join(directory, 'output');
    const child = spawn(executable, [...args, '-ojf', '-of', base, '-f', audio], options);
    child.stdout.resume();
    const [status] = await once(child, 'close');
    const output = `${base}.json`;
    const result = status === 0 ? JSON.parse(await readFile(output, 'utf8')) : null;
    console.log(JSON.stringify({ extension, status,
      words: result?.transcription.reduce((total, entry) => total + (entry.words?.length ?? 0), 0) }));
    if (result) await unlink(output);
    await unlink(audio);
  }
} finally {
  await rmdir(directory);
}
