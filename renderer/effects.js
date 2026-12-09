// WebAssembly-backed video effects. Frames are copied into wasm linear memory,
// processed in place, and copied back.
const EFFECTS = ['none', 'blur', 'grayscale', 'sepia', 'invert', 'bright'];

async function loadEffects(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports;
  let cap = 0;

  function ensure(frameBytes) {
    const need = frameBytes * 2; // frame + blur scratch
    if (need > cap) {
      const pages = Math.ceil((need - x.memory.buffer.byteLength) / 65536);
      if (pages > 0) x.memory.grow(pages);
      cap = x.memory.buffer.byteLength;
    }
  }

  // imageData: ImageData-like {data:Uint8ClampedArray,width,height}
  function apply(name, imageData, opts = {}) {
    if (!name || name === 'none') return;
    const n = imageData.data.length;
    ensure(n);
    const mem = new Uint8Array(x.memory.buffer);
    mem.set(imageData.data, 0);
    switch (name) {
      case 'blur': x.blur(0, n, imageData.width, imageData.height, opts.radius ?? 5); break;
      case 'grayscale': x.grayscale(0, n); break;
      case 'sepia': x.sepia(0, n); break;
      case 'invert': x.invert(0, n); break;
      case 'bright': x.brightness(0, n, opts.delta ?? 40); break;
      default: return;
    }
    imageData.data.set(mem.subarray(0, n));
  }

  function avgLuma(imageData) {
    const n = imageData.data.length;
    ensure(n);
    new Uint8Array(x.memory.buffer).set(imageData.data, 0);
    return x.avgLuma(0, n);
  }

  return { apply, avgLuma, exports: x };
}

if (typeof module !== 'undefined') module.exports = { loadEffects, EFFECTS };
else window.MFEffects = { loadEffects, EFFECTS };
