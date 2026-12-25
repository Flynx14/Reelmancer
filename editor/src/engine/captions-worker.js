// Spracherkennung in einem eigenen Thread. Alles liegt auf der Platte des Nutzers, nichts geht ins Netz.
import { env, pipeline } from '/ki/lib/transformers.web.min.js';

env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = '/ki/'; env.useBrowserCache = false;
const wasm = env.backends.onnx.wasm;
wasm.wasmPaths = { mjs: '/ki/lib/ort-wasm-simd-threaded.asyncify.mjs', wasm: '/ki/lib/ort-wasm-simd-threaded.asyncify.wasm' };
wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency >> 1) || 1)) : 1;
let model;

self.onmessage = async ({ data: { id, audio, language, task = 'transcribe' } }) => {
  try {
    model ??= pipeline('automatic-speech-recognition', 'whisper', { device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } });
    const r = await (await model)(audio, { language, task, return_timestamps: 'word' });
    self.postMessage({ id, words: r.chunks.map((c) => ({ text: c.text, start: c.timestamp[0], end: c.timestamp[1] })) });
  } catch (e) { model = null; self.postMessage({ id, error: e?.message ?? String(e) }); }
};
