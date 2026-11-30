const start = document.querySelector("#start");
const tab = document.querySelector("#tab");

function record(name, stream, context, report) {
  const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64000 });
  let pending = Promise.resolve();
  const chunks = [];
  recorder.ondataavailable = event => {
    if (!event.data.size) return;
    chunks.push({ bytes: event.data.size, hidden: tab.hidden });
    pending = pending.then(async () => window.captureSpike.append(name, await event.data.arrayBuffer()));
  };
  const done = new Promise((resolve, reject) => {
    recorder.onerror = reject;
    recorder.onstop = async () => {
      try {
        await pending;
        const bytes = await window.captureSpike.read(name);
        const size = bytes.byteLength;
        const audio = await context.decodeAudioData(bytes);
        const channel = audio.getChannelData(0);
        let energy = 0;
        let real = 0;
        let imaginary = 0;
        for (let n = 0; n < channel.length; n++) {
          const sample = channel[n];
          const phase = 2 * Math.PI * 440 * n / audio.sampleRate;
          energy += sample * sample;
          real += sample * Math.cos(phase);
          imaginary += sample * Math.sin(phase);
        }
        report[name] = {
          mime: recorder.mimeType, bytes: size, seconds: audio.duration, channels: audio.numberOfChannels,
          rms: Math.sqrt(energy / channel.length), toneAmplitude: 2 * Math.hypot(real, imaginary) / channel.length, chunks,
        };
        if (name === "system") report.systemAudio = audio;
        resolve();
      } catch (error) { reject(error); }
    };
  });
  recorder.start(1000);
  return { done, stop: () => recorder.stop() };
}

start.addEventListener("click", async () => {
  const report = { secure: isSecureContext, origin: location.origin, active: navigator.userActivation.isActive };
  const context = new AudioContext();
  if (location.search === "?verify") {
    try {
      const bytes = await window.captureSpike.read("system");
      const size = bytes.byteLength;
      const audio = await context.decodeAudioData(bytes);
      report.partialFile = { bytes: size, seconds: audio.duration, channels: audio.numberOfChannels };
    } catch (error) {
      report.partialFile = { error: String(error) };
    }
    await context.close();
    await window.captureSpike.finish(report);
    return;
  }
  const capture = async (name, request) => {
    try {
      const stream = await request();
      report[name] = { audio: stream.getAudioTracks().length, video: stream.getVideoTracks().length };
      return stream;
    } catch (error) {
      report[name] = { error: error.name, message: error.message };
      return null;
    }
  };
  const micTask = capture("micRequest", () => navigator.mediaDevices.getUserMedia({ audio: true }));
  const systemTask = capture("systemRequest", () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }));
  const [mic, system] = await Promise.all([micTask, systemTask]);
  for (const track of system?.getVideoTracks() ?? []) track.stop();
  const inputs = [["mic", mic], ["system", system]].filter(([, stream]) => stream?.getAudioTracks().length);
  if (!inputs.length) {
    await window.captureSpike.finish(report);
    return;
  }
  await context.resume();
  try {
    const mixed = context.createMediaStreamDestination();
    for (const [, stream] of inputs) context.createMediaStreamSource(stream).connect(mixed);
    const recordings = inputs.map(([name, stream]) => record(name, new MediaStream(stream.getAudioTracks()), context, report));
    if (inputs.length === 2) recordings.push(record("mixed", mixed.stream, context, report));
    const tone = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.12;
    tone.frequency.value = 440;
    tone.connect(gain).connect(context.destination);
    tone.start();
    setTimeout(() => { tab.hidden = true; tab.inert = true; }, 5000);
    await new Promise(resolve => setTimeout(resolve, 10000));
    tone.stop();
    for (const item of recordings) item.stop();
    await Promise.all(recordings.map(item => item.done));
    for (const [, stream] of inputs) for (const track of stream.getTracks()) track.stop();
    if (report.systemAudio) {
      const replay = context.createBufferSource();
      replay.buffer = report.systemAudio;
      delete report.systemAudio;
      replay.connect(context.destination);
      await new Promise(resolve => { replay.onended = resolve; replay.start(0, 0, 1); });
      report.system.replayedOneSecond = true;
    }
  } catch (error) {
    report.captureError = String(error);
  }
  await context.close();
  await window.captureSpike.finish(report);
}, { once: true });
