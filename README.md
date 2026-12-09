# MeetForge

Video-conferencing desktop app built with **Electron**, **WebRTC** (peer-to-peer mesh) and **WebAssembly** video effects.

## Run

```bash
npm install
npm start          # builds wasm, launches the app (embedded signaling server on :3478)
npm test           # wasm + signaling tests
npm run server     # standalone signaling server (for hosting a room without the app)
npm run dist       # package installers with electron-builder
```

## Meeting across machines

The first app instance hosts signaling (`ws://<its-LAN-IP>:3478`, shown in the lobby). Others enter that address in **Server** and the same **Room**. Use **Copy invite** in a meeting to share it. For internet use, run `npm run server` on a public host and add a TURN server in `renderer/app.js`.

## Features

- Lobby with live preview, mic level meter, camera/mic toggles
- WASM effects (`wasm/effects.wat`, compiled by `wabt`): blur, brighten, mono, sepia, invert, plus low-light detection
- Grid layout, active-speaker highlight, mute/camera indicators, raise hand
- Screen/window sharing with a source picker, chat, participants list
- Shortcuts: `M` mute, `V` camera

## Layout

- `wasm/` — effects in WebAssembly text; `scripts/build-wasm.js` compiles it
- `server/signaling.js` — WebSocket rooms, relays SDP/ICE/chat/state
- `electron/` — main process + preload
- `renderer/` — UI (`app.js`, `effects.js`, `styles.css`)
