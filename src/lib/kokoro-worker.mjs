// The model, phonemizer and MP3 encoder stay off the server's event loop.
// No network access is needed to load or run the downloaded voice pack.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { Mp3Encoder } from "@breezystack/lamejs";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { phonemize } from "phonemizer";

const root = workerData.directory;
const { model: { vocab } } = JSON.parse(await readFile(path.join(root, "tokenizer.json"), "utf8"));
const model = await InferenceSession.create(path.join(root, "onnx/model_quantized.onnx"), {
  executionProviders: ["cpu"],
  intraOpNumThreads: 2,
  interOpNumThreads: 1,
});

const voices = new Map();
async function styleFor(parts, length) {
  // Each row in a voice file describes a different utterance length.
  const style = new Float32Array(256);
  for (const { id, weight } of parts) {
    if (!voices.has(id)) {
      const bytes = await readFile(path.join(root, "voices", id + ".bin"));
      voices.set(id, new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
    }
    const vector = voices.get(id);
    for (let i = 0; i < style.length; i++) style[i] += vector[length * 256 + i] * weight;
  }
  return new Tensor("float32", style, [1, style.length]);
}

async function phones(text, accent) {
  // eSpeak drops punctuation. Preserve the pauses for Kokoro, including
  // those around dialogue, and keep numbers such as 3.5 in one piece.
  const pieces = text.replace(/\s+/g, " ").split(/([;:!?…"“”,—]|\.(?!\d))/u);
  let result = "";
  for (const [i, piece] of pieces.entries()) {
    if (i % 2 || !piece.trim()) result += piece;
    else {
      if (piece.startsWith(" ")) result += " ";
      result += (await phonemize(piece, accent)).join(" ");
      if (piece.endsWith(" ")) result += " ";
    }
  }
  return result.replaceAll("ʲ", "j").replaceAll("r", "ɹ").replaceAll("x", "k").replaceAll("ɬ", "l").trim();
}

async function speak({ input, parts, speed }) {
  const accent = parts[0].id.startsWith("b") ? "en" : "en-us";
  const symbols = Array.from(await phones(input, accent)).filter((c) => Object.hasOwn(vocab, c));
  if (!symbols.length) throw new Error("Empty pronunciation");
  const encoder = new Mp3Encoder(1, 24000, 96);
  const buffers = [];
  // A table's speech segments can still exceed the model's context in
  // phonemes. Split at a space when possible and keep every token.
  while (symbols.length) {
    const space = symbols.lastIndexOf(" ", 508);
    const count = symbols.length > 509 && space > 250 ? space + 1 : 509;
    const ids = symbols.splice(0, count).map((c) => vocab[c]);
    const tokens = BigInt64Array.from([0, ...ids, 0], BigInt);
    const { waveform } = await model.run({
      input_ids: new Tensor("int64", tokens, [1, tokens.length]),
      style: await styleFor(parts, ids.length),
      speed: new Tensor("float32", [speed], [1]),
    });
    const pcm = Int16Array.from(waveform.data, (v) => Math.round(32767 * Math.min(1, Math.max(-1, v))));
    for (let i = 0; i < pcm.length; i += 1152) {
      buffers.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
    }
  }
  buffers.push(encoder.flush());
  return Buffer.concat(buffers.map((chunk) => Buffer.from(chunk)));
}

parentPort.on("message", async (job) => {
  try {
    const audio = await speak(job);
    parentPort.postMessage(audio);
  } catch {
    parentPort.postMessage(null);
  }
});
