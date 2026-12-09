# MeetForge

Video-conferencing desktop app built with **Electron**, **WebRTC** (peer-to-peer mesh) and **WebAssembly** video effects.

## Quick start

```bash
npm install
npm start          # builds the wasm module and launches the app (embedded signaling server on :3478)
```

Requires Node 18+. If `npm start` says *Electron failed to install correctly*, see [Troubleshooting](docs/ARCHITECTURE.md#troubleshooting).

## Using it

1. **Lobby**: check your preview, toggle mic/camera, pick an effect, enter name + room.
2. **Join meeting**. Others join the same room name.
3. In the meeting: mute (`M`), camera (`V`), effect menu, share screen, raise hand, chat/people panel, leave.

### Meeting across machines
The first app instance hosts signaling at `ws://<its-LAN-IP>:3478` (shown in the lobby). Others put that address in **Server** and use the same **Room**. **Copy invite** copies both. For internet use, run `npm run server` on a public host (ideally behind `wss://`) and add a TURN server.

## Features

- Live preview with mic level meter and low-light hint
- WebAssembly effects: blur, brighten, mono, sepia, invert
- Auto grid layout, active-speaker highlight, mute/hand indicators
- **Virtual backgrounds**: blur, 4 built-in scenes or your own image (MediaPipe selfie segmentation, WASM; model loads on first use)
- **AI noise cancellation**: RNNoise (WASM in an AudioWorklet), toggle with the 🔇 AI button
- Screen/window sharing with a source picker, presenter layout, webcam bubble, "Stop sharing" bar (system audio is not shared)
- Chat and participants list
- Dark glass UI with animated background

## Scripts

| Script | Purpose |
|---|---|
| `npm start` | Build wasm + run Electron |
| `npm run build:vendor` | Copy MediaPipe + RNNoise assets into `renderer/vendor/` (git-ignored, ~32 MB) |
| `npm run build:wasm` | Compile `wasm/effects.wat` → `effects.wasm` |
| `npm test` | All tests (WASM modules + signaling) |
| `npm run test:wasm` | Per-module WASM tests only |
| `npm run server` | Standalone signaling server (`PORT=3478`) |
| `npm run dist` | Package installers (electron-builder) |

## Project layout

```
wasm/effects.wat        effects source (WebAssembly text)
scripts/build-wasm.js   wat → wasm (wabt)
server/signaling.js     WebSocket rooms, relays SDP/ICE/chat/state
electron/               main process + preload
renderer/               UI: index.html, app.js, effects.js, styles.css
test/                   wasm.test.js (per module), core.test.js
docs/                   ARCHITECTURE.md, WASM.md
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — components, signaling protocol, call flow, limits, troubleshooting
- [WebAssembly modules & testing](docs/WASM.md) — memory contract, every module, automated + manual tests, benchmarking
