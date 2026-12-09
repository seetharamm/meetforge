# MeetForge architecture

```
┌──────────────── Electron app ────────────────┐
│ main process (electron/main.js)              │
│  • starts signaling server on :3478          │
│  • media permissions, screen-source picker   │
│  • IPC: wasm bytes, LAN info, sources        │
│            ▲ contextBridge (preload.js)      │
│ renderer (renderer/*)                        │
│  camera → <video> → canvas → WASM effect     │
│  canvas.captureStream() ─┐                   │
└──────────────────────────┼───────────────────┘
        WebSocket (signal) │   WebRTC (media, P2P)
                  ┌────────▼────────┐        ┌──────────────┐
                  │ signaling server│        │ other peers  │◄── direct audio/video
                  └─────────────────┘        └──────────────┘
```

## Components

### `electron/main.js`, `electron/preload.js`
- Creates the window (`contextIsolation: true`, no Node in the renderer).
- Hosts the signaling server in-process (port from `MEETFORGE_PORT`, default 3478).
- Grants only `media`, `display-capture`, `fullscreen`, `clipboard-sanitized-write`.
- IPC exposed as `window.meetforge`: `wasm()` (file bytes — `fetch` of `file://` is blocked), `info()` (port + LAN IPs), `sources()` / `pickSource(id)` (screen/window list for sharing; `setDisplayMediaRequestHandler` returns the chosen one).

### `server/signaling.js`
WebSocket rooms; **no media passes through it**.

| Client → server | Meaning |
|---|---|
| `{type:'join', room, name}` | Enter room; reply `joined {id, peers[]}`; others get `peer {id,name}` |
| `{type:'signal', to, data}` | Relay SDP/ICE to one peer (`from` added) |
| `{type:'chat', data}` / `{type:'state', data}` | Broadcast to the rest of the room (`from`, `name` added) |

Disconnect → `left {id}` to the room; empty rooms are deleted. Run standalone: `npm run server` (`PORT=…`).

### Renderer
- `effects.js` – loads the WASM module and wraps it (see [WASM.md](WASM.md)).
- `app.js` – single IIFE:
  - **Pipeline**: raw `<video>` → 640×360 canvas → optional WASM effect → canvas. A placeholder avatar is drawn when the camera is off or missing; screen share swaps the source (up to 1280 px wide, no effect, no mirror). `canvas.captureStream(30)` + mic track = the outgoing stream. Because the *canvas* track is what is sent, effects apply to what others see, and changing effects/camera/screen never needs renegotiation.
  - **Mesh WebRTC**: the *joiner* offers to every existing peer; existing peers answer (avoids glare). ICE candidates relay via signaling; a per-peer promise chain keeps SDP/ICE ordered. STUN: `stun.l.google.com`.
  - **State sync**: `{hand, mic, cam, sharing}` broadcast on change and when someone joins.
  - **Speaking**: `AnalyserNode` RMS per stream (> 0.04 → green tile).
  - **Low-light hint**: `avgLuma` sampled every 45 frames.
- `styles.css` – dark glass theme; CSS grid (`data-n` picks the column count).

## Call flow

1. A joins `room1` → server replies `joined` (no peers).
2. B joins → B receives `peers:[A]`, creates an RTCPeerConnection and sends an offer via `signal`; A gets `peer`, creates a tile, answers.
3. ICE is exchanged; media flows A↔B directly; each side's `ontrack` attaches the stream to a tile.

## Limits & design notes

- Mesh topology: every peer uploads to every other peer. Comfortable up to ~4–6 participants; larger rooms need an SFU.
- No TURN: peers behind strict NATs may fail to connect; add TURN in `makePeer()` `iceServers`.
- No auth or encryption on signaling (use `wss://` behind a reverse proxy for internet use). Media is encrypted by WebRTC (DTLS-SRTP).
- Effects run on the UI thread (≈15 ms for blur). A Worker + `OffscreenCanvas` is the natural next step.
- Settings (name, room, server) persist in `localStorage` key `mf.prefs`.

## Testing layers

| Layer | How |
|---|---|
| WASM modules | `npm run test:wasm` (see WASM.md) |
| Signaling | `npm test` (`test/core.test.js`) |
| End-to-end | Two Chrome instances with fake media devices joining one room (puppeteer) |
| Electron smoke | `npm start`; `lsof -iTCP:3478` should show the app listening |

## Packaging

`npm run dist` (electron-builder; config in `package.json` → `build`). Only `electron/`, `renderer/`, `server/` and `wasm/effects.wasm` ship.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Electron failed to install correctly` | `node node_modules/electron/install.js`, or delete `node_modules/electron` and reinstall; with npm ≥11 run `npm install-scripts approve electron` |
| `Cannot reach ws://…` in lobby | Server must point at the host running the app/server; open port 3478 in the firewall |
| Remote tile stuck on "Connecting…" | Peers can't connect directly → add a TURN server |
| No camera | App joins with an avatar tile; check the OS camera permission for Electron |
| Joined but nobody is there | Room names are exact-match; check spelling |
