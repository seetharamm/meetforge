# WebAssembly modules & how to test each

All effects live in one WebAssembly module: `wasm/effects.wat` (text) → `wasm/effects.wasm` (binary, built by `npm run build:wasm` using `wabt`; the `.wasm` is git-ignored, always rebuilt by `npm start` / `npm test`).

## Memory contract

The module owns one linear memory (`memory`, starts at 1 page = 64 KiB). The JS wrapper `renderer/effects.js` manages it:

| Region | Offset | Size | Purpose |
|---|---|---|---|
| Frame | `0` | `w*h*4` | RGBA pixels (copied in from `ImageData`, copied back after) |
| Scratch | `w*h*4` | `w*h*4` | Temporary frame, used only by `blur` |

`ensure()` grows memory so frame + scratch fit. Pixels are 8-bit RGBA; **alpha is never modified** except `blur`, which writes 255.
`n` below always means the frame length in **bytes** (`w*h*4`).

## Modules (exports)

| Export | Signature | What it does | Cost |
|---|---|---|---|
| `grayscale` | `(p, n)` | `y = (77r + 150g + 29b) >> 8`, written to R, G, B | O(pixels) |
| `sepia` | `(p, n)` | 3×3 sepia matrix in fixed point (`/256`), clamped to 255 | O(pixels) |
| `invert` | `(p, n)` | `255 - c` on R, G, B | O(pixels) |
| `brightness` | `(p, n, delta)` | adds `delta` (−255…255) to R, G, B, clamped to 0…255 | O(pixels) |
| `blur` | `(p, q, w, h, r)` | Separable box blur, radius `r` (window `2r+1`), edges clamped; horizontal pass `p→q`, vertical pass `q→p`; writes alpha 255 | O(pixels·r) |
| `avgLuma` | `(p, n) → i32` | Mean luma 0…255 (same weights as grayscale); drives the "too dark" hint | O(pixels) |

JS names in `apply(name, imageData, opts)`: `none`, `blur` (`opts.radius`, default 5), `grayscale`, `sepia`, `invert`, `bright` (`opts.delta`, default 40). The app uses radius 4 and delta 45.

## Build

```bash
npm run build:wasm        # wat → wasm, validates the module; prints byte size
```

A syntax or validation error in the `.wat` fails the build with the exact line.

## Automated tests (one per module)

```bash
npm run test:wasm                                            # all module tests (test/wasm.test.js)
node --test --test-name-pattern="^blur$" test/wasm.test.js   # a single module
```

| Test | What it proves |
|---|---|
| module surface | Exports are exactly `avgLuma, blur, brightness, grayscale, invert, sepia` + `memory` (catches accidental API changes) |
| grayscale | White/black unchanged, pure green → 149, pure blue → 28, alpha preserved |
| sepia | White clamps to `[255,255,238]`, red → `[99,88,68]`, black stays black |
| invert | Correct values, alpha preserved, applying twice restores the original |
| brightness | Positive, negative, clamp at 0 and 255, delta 0 is identity |
| blur | Radius 0 identity; flat image unchanged; on a **non-square** image an impulse spreads equally in x and y (verifies both strides) and stays inside the radius |
| avgLuma | Black = 0, white = 255, half black/half white = 127 |
| memory growth | A 1920×1080 frame runs through every effect (forces `memory.grow`) |
| loader | `none` and unknown effect names leave pixels untouched |

`npm test` runs these plus `test/core.test.js` (basic effects + signaling server rooms/relay).

### Adding a test for a new module

1. Add the function to `effects.wat` with `(export "name")`; rebuild.
2. Add a `case` in `renderer/effects.js` `apply()` and the name to `EFFECTS`.
3. Add it to the expected list in the *module surface* test, and write a test with a hand-computed pixel (use integer math, e.g. `255*150>>8 = 149`).

## Manual testing

### Node REPL (fastest)

```bash
node -e "
const fs=require('fs');const {loadEffects}=require('./renderer/effects');
loadEffects(fs.readFileSync('wasm/effects.wasm')).then(fx=>{
  const d={width:2,height:1,data:new Uint8ClampedArray([255,0,0,255, 0,0,255,255])};
  fx.apply('grayscale',d); console.log([...d.data]);   // [76,76,76,255, 28,28,28,255]
  console.log(fx.avgLuma(d));
});"
```

### Inside the running app (DevTools)

Open DevTools (`Cmd+Alt+I` / `Ctrl+Shift+I` in Electron, F12 in a browser). `window.__mf` exposes app state:

```js
__mf.fx.exports.memory.buffer.byteLength          // current wasm memory
const c = __mf.out, g = c.getContext('2d');
const im = g.getImageData(0, 0, c.width, c.height);
performance.mark('a'); __mf.fx.apply('blur', im, { radius: 6 }); performance.measure('blur','a');
g.putImageData(im, 0, 0);                         // see the result on your own tile
```

The top bar shows `fps · ms/frame · WASM` — compare effect **None** vs **Blur** to see the per-frame cost (blur ≈ 15 ms at 640×360 on an M-series Mac).

### Visual check in the browser (no Electron)

```bash
python3 -m http.server 4200      # from the project root
# open http://127.0.0.1:4200/renderer/index.html  (Chrome; allow camera)
```

Pick each effect chip in the lobby and confirm the preview: Mono (grey), Sepia (brown), Invert (negative), Brighten (lighter), Blur (soft). Without a camera, Chrome flags `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` provide a test pattern.

### Benchmarking

```bash
node -e "
const fs=require('fs');const {loadEffects}=require('./renderer/effects');
loadEffects(fs.readFileSync('wasm/effects.wasm')).then(fx=>{
 const d={width:640,height:360,data:new Uint8ClampedArray(640*360*4).fill(128)};
 for(const [e,o] of [['grayscale'],['sepia'],['invert'],['bright'],['blur',{radius:4}],['blur',{radius:8}]]){
  const t=performance.now();for(let i=0;i<50;i++)fx.apply(e,d,o);
  console.log(e,JSON.stringify(o||{}),((performance.now()-t)/50).toFixed(2),'ms/frame');}
});"
```

The budget is 33 ms/frame at 30 fps, including the copy in/out.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `wasm/effects.wasm` missing | Run `npm run build:wasm` |
| `CompileError` / validation error | Fix the reported line in `effects.wat` |
| Effect looks shifted/skewed | Wrong `w`/`h` passed to `blur`; must match the `ImageData` size |
| App slow with Blur | Lower the radius in `app.js` (`S.fx.apply(..., { radius: 4 })`) or reduce the capture size |
