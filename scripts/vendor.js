// Copies third-party runtime assets (MediaPipe segmentation WASM, RNNoise WASM + worklet)
// from node_modules into renderer/vendor so the app can load them offline.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(root, 'renderer', 'vendor', ...p);

const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

const mp = nm('@mediapipe', 'tasks-vision');
copy(path.join(mp, 'vision_bundle.mjs'), out('mediapipe', 'vision_bundle.mjs'));
for (const f of fs.readdirSync(path.join(mp, 'wasm'))) copy(path.join(mp, 'wasm', f), out('mediapipe', 'wasm', f));

const ns = nm('@sapphi-red', 'web-noise-suppressor', 'dist');
copy(path.join(ns, 'index.js'), out('rnnoise', 'index.js'));
copy(path.join(ns, 'rnnoise', 'workletProcessor.js'), out('rnnoise', 'workletProcessor.js'));
copy(path.join(ns, 'rnnoise.wasm'), out('rnnoise', 'rnnoise.wasm'));
copy(path.join(ns, 'rnnoise_simd.wasm'), out('rnnoise', 'rnnoise_simd.wasm'));

console.log('vendor assets copied to renderer/vendor');
