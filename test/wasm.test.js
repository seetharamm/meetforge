// One suite per WASM module (exported function). Run: npm run test:wasm
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadEffects } = require('../renderer/effects');

const bytes = fs.readFileSync(path.join(__dirname, '..', 'wasm', 'effects.wasm'));
const img = (w, h, px) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(typeof px === 'function' ? px(i) : px, i * 4);
  return { data, width: w, height: h };
};
const px = (im, i) => [...im.data.slice(i * 4, i * 4 + 4)];
const load = () => loadEffects(bytes);

test('module surface: exports exactly the documented functions', async () => {
  const fx = await load();
  const fns = Object.keys(fx.exports).filter((k) => typeof fx.exports[k] === 'function').sort();
  assert.deepStrictEqual(fns, ['avgLuma', 'blur', 'brightness', 'grayscale', 'invert', 'sepia']);
  assert.ok(fx.exports.memory instanceof WebAssembly.Memory);
});

test('grayscale', async () => {
  const fx = await load();
  const a = img(2, 2, (i) => [[255, 255, 255, 7], [0, 0, 0, 9], [0, 255, 0, 11], [0, 0, 255, 13]][i]);
  fx.apply('grayscale', a);
  assert.deepStrictEqual(px(a, 0), [255, 255, 255, 7]); // white stays white, alpha untouched
  assert.deepStrictEqual(px(a, 1), [0, 0, 0, 9]);
  assert.deepStrictEqual(px(a, 2), [149, 149, 149, 11]); // 255*150>>8
  assert.deepStrictEqual(px(a, 3), [28, 28, 28, 13]);    // 255*29>>8
});

test('sepia', async () => {
  const fx = await load();
  const a = img(2, 1, (i) => (i ? [255, 0, 0, 255] : [255, 255, 255, 255]));
  fx.apply('sepia', a);
  assert.deepStrictEqual(px(a, 0), [255, 255, 238, 255]); // r,g clamp to 255
  assert.deepStrictEqual(px(a, 1), [99, 88, 68, 255]);
  const z = img(1, 1, [0, 0, 0, 255]); fx.apply('sepia', z);
  assert.deepStrictEqual(px(z, 0), [0, 0, 0, 255]);
});

test('invert', async () => {
  const fx = await load();
  const a = img(3, 1, (i) => [i * 100, 10, 255, 42]);
  fx.apply('invert', a);
  assert.deepStrictEqual(px(a, 0), [255, 245, 0, 42]);
  assert.deepStrictEqual(px(a, 2), [55, 245, 0, 42]);
  fx.apply('invert', a); // involution
  assert.deepStrictEqual(px(a, 0), [0, 10, 255, 42]);
});

test('brightness: add, subtract, clamp, zero', async () => {
  const fx = await load();
  let a = img(2, 1, [100, 150, 250, 255]);
  fx.apply('bright', a, { delta: 30 });
  assert.deepStrictEqual(px(a, 0), [130, 180, 255, 255]);
  a = img(2, 1, [100, 20, 250, 255]);
  fx.apply('bright', a, { delta: -50 });
  assert.deepStrictEqual(px(a, 1), [50, 0, 200, 255]);
  a = img(2, 1, [1, 2, 3, 255]);
  fx.apply('bright', a, { delta: 0 });
  assert.deepStrictEqual(px(a, 0), [1, 2, 3, 255]);
});

test('blur', async () => {
  const fx = await load();
  // radius 0 is identity
  let a = img(5, 3, (i) => [i * 10, i * 5, i, 255]);
  const before = [...a.data];
  fx.apply('blur', a, { radius: 0 });
  assert.deepStrictEqual([...a.data], before);

  // flat image is invariant at any radius, alpha forced to 255
  a = img(9, 5, [90, 120, 30, 100]);
  fx.apply('blur', a, { radius: 3 });
  for (let i = 0; i < 45; i++) assert.deepStrictEqual(px(a, i), [90, 120, 30, 255]);

  // non-square image: a single impulse spreads symmetrically in x and y (checks both strides)
  const w = 11, h = 7;
  a = img(w, h, [0, 0, 0, 255]);
  a.data.set([255, 255, 255, 255], (3 * w + 5) * 4);
  fx.apply('blur', a, { radius: 1 });
  const at = (x, y) => a.data[(y * w + x) * 4];
  assert.ok(at(5, 3) > 0);
  assert.strictEqual(at(4, 3), at(6, 3));
  assert.strictEqual(at(5, 2), at(5, 4));
  assert.strictEqual(at(4, 3), at(5, 2)); // equal horizontal / vertical spread
  assert.strictEqual(at(2, 3), 0);        // outside radius stays black
  assert.strictEqual(at(5, 0), 0);
});

test('avgLuma', async () => {
  const fx = await load();
  assert.strictEqual(fx.avgLuma(img(4, 4, [0, 0, 0, 255])), 0);
  assert.strictEqual(fx.avgLuma(img(4, 4, [255, 255, 255, 255])), 255);
  const half = img(2, 1, (i) => (i ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  assert.strictEqual(fx.avgLuma(half), 127);
});

test('memory growth: full-HD frame through every effect', async () => {
  const fx = await load();
  const before = fx.exports.memory.buffer.byteLength;
  const a = img(1920, 1080, [10, 20, 30, 255]);
  for (const e of ['grayscale', 'sepia', 'invert', 'bright']) fx.apply(e, a);
  assert.ok(fx.exports.memory.buffer.byteLength > before);
  assert.strictEqual(a.data.length, 1920 * 1080 * 4);
});

test('loader: none/unknown effects are no-ops', async () => {
  const fx = await load();
  const a = img(2, 2, [1, 2, 3, 4]); const before = [...a.data];
  fx.apply('none', a); fx.apply('does-not-exist', a);
  assert.deepStrictEqual([...a.data], before);
});
