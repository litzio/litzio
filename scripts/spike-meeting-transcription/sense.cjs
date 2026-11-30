const { createRequire } = require("node:module");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const root = process.argv[2];
const modelDir = process.argv[3];
const language = process.argv[4];
const numThreads = Number(process.argv[5]);
const inputs = JSON.parse(readFileSync(process.argv[6], "utf8"));
const requireRunnerPackage = createRequire(path.join(root, "short", "package.json"));
const sherpa = requireRunnerPackage("sherpa-onnx-node");

const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    senseVoice: { model: path.join(modelDir, "model.int8.onnx"), language, useInverseTextNormalization: false },
    tokens: path.join(modelDir, "tokens.txt"),
    numThreads,
    provider: "cpu",
  },
});
for (const file of inputs) {
  const audio = sherpa.readWave(file);
  const stream = recognizer.createStream();
  stream.acceptWaveform(audio);
  const start = performance.now();
  recognizer.decode(stream);
  const elapsed = (performance.now() - start) / 1000;
  process.stdout.write(JSON.stringify({ ...recognizer.getResult(stream), decodeSeconds: elapsed }) + "\n");
}
