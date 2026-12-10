(() => {
  const $ = (id) => document.getElementById(id);
  const FX = [['none', 'None'], ['blur', 'Blur'], ['bright', 'Brighten'], ['grayscale', 'Mono'], ['sepia', 'Sepia'], ['invert', 'Invert']];
  const ICON = {
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>',
    micOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M9 9v2a3 3 0 0 0 5 2M15 9V5a3 3 0 0 0-6 0M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v4"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10l6-3v10l-6-3"/></svg>',
    camOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M16 11V9a3 3 0 0 0-3-3H7M2 8v7a3 3 0 0 0 3 3h8M16 10l6-3v10l-6-3"/></svg>',
    share: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 14V8M9 11l3-3 3 3M8 21h8"/></svg>',
    hand: '<svg viewBox="0 0 24 24"><path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V3.5a1.5 1.5 0 0 1 3 0V11M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-1.5-2.5a1.5 1.5 0 0 1 2.5-1.5L8 15"/></svg>',
    chat: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z"/></svg>',
    leave: '<svg viewBox="0 0 24 24"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" transform="rotate(135 12 12)"/></svg>',
  };

  const S = {
    effect: 'none', mic: true, cam: true, sharing: false, hand: false, hasAudio: false, hasVideo: false,
    raw: null, rawVideo: document.createElement('video'), audioTrack: null, screen: null, screenVideo: document.createElement('video'),
    out: $('previewCanvas'), outStream: null, fx: null, name: '', ws: null, myId: null,
    peers: new Map(), joined: false, startedAt: 0, lightWarned: false,
  };
  S.rawVideo.muted = true; S.rawVideo.playsInline = true; S.rawVideo.autoplay = true;
  // Attached (but invisible) so Windows keeps decoding frames; detached video elements can stay blank there.
  for (const v of [S.rawVideo, S.screenVideo]) { v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:0;top:0'; document.body.appendChild(v); }
  S.screenVideo.muted = true; S.screenVideo.playsInline = true;
  const ctx = S.out.getContext('2d', { willReadFrequently: true });

  // ---- virtual backgrounds (MediaPipe selfie segmentation, runs as WASM; blur uses our own WASM module)
  const W = 640, H = 360, SW = 256, SH = 144;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const work = mk(W, H), person = mk(W, H), small = mk(SW, SH), maskC = mk(SW, SH), bgBlur = mk(320, 180);
  const wctx = work.getContext('2d'), pctx = person.getContext('2d'), sctx = small.getContext('2d', { willReadFrequently: true });
  const mctx = maskC.getContext('2d'), bctx = bgBlur.getContext('2d', { willReadFrequently: true });
  const maskImg = mctx.createImageData(SW, SH);
  const BGS = [['none', 'None'], ['blur', 'Blur'], ['aurora', 'Aurora'], ['sunset', 'Sunset'], ['ocean', 'Ocean'], ['studio', 'Studio'], ['custom', 'Upload…']];
  const bgCache = {};
  S.bg = 'none'; S.seg = null; S.segState = 'idle'; S.hasMask = false;

  function makeBg(key) {
    if (bgCache[key]) return bgCache[key];
    const c = mk(W, H), g = c.getContext('2d');
    const grad = (stops, x1 = 0, y1 = 0, x2 = W, y2 = H) => { const l = g.createLinearGradient(x1, y1, x2, y2); stops.forEach(([o, col]) => l.addColorStop(o, col)); g.fillStyle = l; g.fillRect(0, 0, W, H); };
    const glow = (x, y, r, col) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'transparent'); g.fillStyle = rg; g.fillRect(0, 0, W, H); };
    if (key === 'aurora') { grad([[0, '#0b1026'], [1, '#1b0f3a']]); glow(180, 120, 260, 'rgba(34,211,238,.55)'); glow(470, 220, 280, 'rgba(124,92,255,.55)'); glow(330, 330, 200, 'rgba(52,211,153,.35)'); }
    else if (key === 'sunset') { grad([[0, '#ff7a59'], [.55, '#c2417a'], [1, '#3a1c71']], 0, 0, 0, H); glow(320, 250, 180, 'rgba(255,214,102,.8)'); }
    else if (key === 'ocean') { grad([[0, '#a7e8ff'], [.5, '#2b8fd8'], [1, '#0b2a5b']], 0, 0, 0, H); glow(520, 60, 120, 'rgba(255,255,255,.6)'); }
    else if (key === 'studio') { grad([[0, '#20232e'], [1, '#12141b']]); g.fillStyle = 'rgba(255,255,255,.05)'; for (let x = 40; x < W; x += 90) g.fillRect(x, 0, 36, H); glow(320, 0, 330, 'rgba(255,255,255,.18)'); }
    else grad([[0, '#222'], [1, '#111']]);
    return (bgCache[key] = c);
  }

  async function ensureSegmenter() {
    if (S.seg || S.segState === 'loading') return !!S.seg;
    S.segState = 'loading'; showModelHint('Loading background model…');
    try {
      const mp = await import('./vendor/mediapipe/vision_bundle.mjs');
      const files = await mp.FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', location.href).href);
      const opts = (delegate) => ({ baseOptions: { modelAssetPath: new URL('./models/selfie_segmenter.tflite', location.href).href, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false });
      try { S.seg = await mp.ImageSegmenter.createFromOptions(files, opts('GPU')); }
      catch { S.seg = await mp.ImageSegmenter.createFromOptions(files, opts('CPU')); }
      S.segState = 'ready'; showModelHint('');
    } catch (e) {
      console.error('segmenter', e); S.segState = 'error'; S.bg = 'none'; buildChips();
      showModelHint('Background model failed to load: ' + e.message);
    }
    return !!S.seg;
  }
  function showModelHint(t) { const el = $('modelHint'); el.textContent = t; el.hidden = !t; }

  function updateMask() {
    S.seg.segmentForVideo(small, performance.now(), (res) => {
      const f = res.confidenceMasks[0].getAsFloat32Array(), d = maskImg.data;
      for (let i = 0; i < f.length; i++) {
        const t = Math.min(1, Math.max(0, (f[i] - 0.35) / 0.4)); // soft threshold removes halo
        d[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
      }
      mctx.putImageData(maskImg, 0, 0); S.hasMask = true;
    });
  }

  function compositeBackground() {
    wctx.drawImage(S.rawVideo, 0, 0, W, H);
    sctx.drawImage(S.rawVideo, 0, 0, SW, SH);
    try { updateMask(); } catch (e) { console.error(e); S.bg = 'none'; S.seg = null; S.segState = 'error'; buildChips(); return false; }
    if (!S.hasMask) return false;
    pctx.globalCompositeOperation = 'copy'; pctx.drawImage(work, 0, 0);
    pctx.globalCompositeOperation = 'destination-in'; pctx.filter = 'blur(1.2px)'; pctx.drawImage(maskC, 0, 0, W, H); pctx.filter = 'none';
    if (S.bg === 'blur') {
      bctx.drawImage(work, 0, 0, 320, 180);
      const im = bctx.getImageData(0, 0, 320, 180); S.fx.apply('blur', im, { radius: 6 }); bctx.putImageData(im, 0, 0);
      ctx.drawImage(bgBlur, 0, 0, W, H);
    } else ctx.drawImage(S.bg === 'custom' && S.customBg ? S.customBg : makeBg(S.bg), 0, 0, W, H);
    ctx.drawImage(person, 0, 0);
    return true;
  }

  const toast = (t) => { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), Math.max(2600, t.length * 70)); };
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  const hue = (n) => [...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

  // ---- audio analysis (speaking indicators + meter)
  let ac; const analysers = new Map();
  function watchAudio(key, stream, onLevel) {
    if (!stream || !stream.getAudioTracks().length) return;
    ac = ac || new AudioContext({ sampleRate: 48000 });
    const a = ac.createAnalyser(); a.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(a);
    analysers.set(key, { a, buf: new Uint8Array(a.fftSize), onLevel });
  }
  setInterval(() => {
    for (const { a, buf, onLevel } of analysers.values()) {
      a.getByteTimeDomainData(buf);
      let s = 0; for (const v of buf) { const d = (v - 128) / 128; s += d * d; }
      onLevel(Math.sqrt(s / buf.length));
    }
  }, 120);

  // ---- video pipeline
  let frames = 0, procMs = 0, tick = 0, fpsText = '';
  function setSize(w, h) { if (S.out.width !== w || S.out.height !== h) { S.out.width = w; S.out.height = h; } }

  function drawPlaceholder() {
    setSize(640, 360);
    const h = hue(S.name || 'x'), g = ctx.createLinearGradient(0, 0, 640, 360);
    g.addColorStop(0, `hsl(${h} 55% 22%)`); g.addColorStop(1, `hsl(${(h + 60) % 360} 55% 12%)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = `hsl(${h} 70% 60%)`; ctx.beginPath(); ctx.arc(320, 180, 62, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '600 52px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(initials(S.name || '?'), 320, 184);
  }

  function frame() {
    const t0 = performance.now();
    if (S.sharing && S.screenVideo.videoWidth) {
      const sc = Math.min(1, 1280 / S.screenVideo.videoWidth);
      setSize(Math.round(S.screenVideo.videoWidth * sc), Math.round(S.screenVideo.videoHeight * sc));
      ctx.drawImage(S.screenVideo, 0, 0, S.out.width, S.out.height);
      if (S.hasVideo && S.cam && S.rawVideo.videoWidth) { // webcam bubble over the shared screen
        const r = Math.round(S.out.height * 0.12), cx = r + 18, cy = S.out.height - r - 18;
        const vw = S.rawVideo.videoWidth, vh = S.rawVideo.videoHeight, s = Math.min(vw, vh);
        ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.clip();
        ctx.drawImage(S.rawVideo, (vw - s) / 2, (vh - s) / 2, s, s, cx - r, cy - r, r * 2, r * 2); ctx.restore();
        ctx.lineWidth = 4; ctx.strokeStyle = '#7c5cff'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
      }
    } else if (S.hasVideo && S.cam && S.rawVideo.videoWidth) {
      setSize(W, H);
      const composed = S.bg !== 'none' && S.seg && compositeBackground();
      if (!composed) ctx.drawImage(S.rawVideo, 0, 0, W, H);
      const needFx = S.effect !== 'none', checkLight = tick % 45 === 0;
      if (needFx || checkLight) {
        const img = ctx.getImageData(0, 0, W, H);
        if (checkLight) {
          const l = S.fx.avgLuma(img), dark = l < 55;
          $('lightHint').hidden = !(dark && S.effect === 'none');
          if (dark && S.effect === 'none' && S.joined && !S.lightWarned) { S.lightWarned = true; toast('Looks dark — try the Brighten effect'); }
        }
        if (needFx) { S.fx.apply(S.effect, img, { radius: 4, delta: 45 }); ctx.putImageData(img, 0, 0); }
      }
    } else drawPlaceholder();
    tick++; frames++; procMs += performance.now() - t0;
  }
  setInterval(frame, 1000 / 30);
  const rawLuma = () => { const c = mk(160, 90), g = c.getContext('2d'); g.drawImage(S.rawVideo, 0, 0, 160, 90); return Math.round(S.fx.avgLuma(g.getImageData(0, 0, 160, 90))); };
  // Some webcam drivers return black frames at 720p; if so, retry with other resolutions.
  async function rescueBlackCamera() {
    if (!S.hasVideo || !S.rawVideo.videoWidth || rawLuma() > 12) return;
    const ladder = [{ width: 640, height: 480 }, { width: 960, height: 540 }, {}];
    for (const size of ladder) {
      try {
        S.rawVideo.srcObject?.getTracks().forEach((t) => t.stop());
        const st = await navigator.mediaDevices.getUserMedia({ video: size });
        S.rawVideo.srcObject = st; await S.rawVideo.play();
        await new Promise((r) => setTimeout(r, 1500));
        console.log('camera retry', JSON.stringify(size), 'luma:', rawLuma());
        if (rawLuma() > 12) { toast('Camera was returning black frames; switched resolution'); return; }
      } catch (e) { console.log('camera retry failed:', e.name, e.message); }
    }
    toast('Camera is returning black frames — check the privacy shutter/key or close other apps using it');
  }
  setTimeout(rescueBlackCamera, 3500);
  for (const t of [4000, 12000]) setTimeout(() => console.log(`raw camera luma @${t / 1000}s:`, S.rawVideo.videoWidth ? rawLuma() : 'no frame', '(0 = pitch black, ~100 = normal)'), t);
  setTimeout(() => { const d = ctx.getImageData(0, 0, S.out.width, S.out.height); console.log('local canvas:', JSON.stringify({ w: S.out.width, h: S.out.height, luma: Math.round(S.fx.avgLuma(d)), cam: S.cam, hasVideo: S.hasVideo })); }, 6000);
  setInterval(() => {
    fpsText = `${frames} fps · ${(procMs / Math.max(frames, 1)).toFixed(1)} ms/frame${S.effect !== 'none' ? ' · WASM' : ''}`;
    $('fps').textContent = fpsText; frames = 0; procMs = 0;
    if (S.joined) { const s = Math.floor((Date.now() - S.startedAt) / 1000); $('clock').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
  }, 1000);

  // ---- AI noise cancellation (RNNoise compiled to WASM, running in an AudioWorklet)
  S.nc = true; S.ncReady = false;
  async function setupNoise(track) {
    try {
      ac = ac || new AudioContext({ sampleRate: 48000 });
      const rn = await import('./vendor/rnnoise/index.js');
      const wasmBinary = await rn.loadRnnoise({ url: new URL('./vendor/rnnoise/rnnoise.wasm', location.href).href, simdUrl: new URL('./vendor/rnnoise/rnnoise_simd.wasm', location.href).href });
      await ac.audioWorklet.addModule(new URL('./vendor/rnnoise/workletProcessor.js', location.href).href);
      const src = ac.createMediaStreamSource(new MediaStream([track]));
      const node = new rn.RnnoiseWorkletNode(ac, { wasmBinary, maxChannels: 1 });
      const dest = ac.createMediaStreamDestination();
      S.ncNodes = { src, node, dest }; S.ncReady = true;
      applyNoise();
      return dest.stream.getAudioTracks()[0];
    } catch (e) { console.error('rnnoise', e); S.ncReady = false; S.nc = false; return null; }
  }
  function applyNoise() {
    const n = S.ncNodes; if (!n) return;
    n.src.disconnect(); n.node.disconnect();
    if (S.nc) { n.src.connect(n.node); n.node.connect(n.dest); } else n.src.connect(n.dest);
    if (ac.state !== 'running') ac.resume();
  }
  function toggleNc() {
    if (!S.ncReady) return toast('AI noise cancellation unavailable');
    S.nc = !S.nc; applyNoise(); refreshButtons(); toast(S.nc ? 'AI noise cancellation on' : 'Noise cancellation off');
  }
  $('lNc').onclick = $('bNc').onclick = toggleNc;

  const MEDIA_ERR = {
    NotAllowedError: 'permission denied — allow camera access in the OS privacy settings (Windows: Settings → Privacy → Camera → allow desktop apps)',
    NotReadableError: 'camera is in use by another app (close Teams/Zoom/browser tabs using it)',
    NotFoundError: 'no camera detected',
    InsecureContext: 'open MeetForge as the desktop app (a plain http:// page cannot use the camera)',
    OverconstrainedError: 'camera does not support the requested resolution',
  };
  // Camera and mic are requested separately so a failure of one never loses the other.
  async function getMedia() {
    const tracks = []; S.mediaErrors = {};
    if (!navigator.mediaDevices) { S.mediaErrors.video = { name: 'InsecureContext', message: 'camera needs the MeetForge desktop app (or https/localhost), not a plain http:// page' }; return null; }
    const attempts = [['video', [{ video: { width: { ideal: 1280 }, height: { ideal: 720 } } }, { video: true }]],
      ['audio', [{ audio: { echoCancellation: true, noiseSuppression: false } }, { audio: true }]]];
    for (const [kind, list] of attempts) {
      for (const c of list) {
        try { tracks.push(...(await navigator.mediaDevices.getUserMedia(c)).getTracks()); delete S.mediaErrors[kind]; break; }
        catch (e) { S.mediaErrors[kind] = e; console.error(kind, e.name, e.message); }
      }
    }
    return tracks.length ? new MediaStream(tracks) : null;
  }

  async function init() {
    const bytes = window.meetforge ? new Uint8Array(await window.meetforge.wasm()) : await (await fetch('../wasm/effects.wasm')).arrayBuffer();
    S.fx = await MFEffects.loadEffects(bytes);

    const info = window.meetforge ? await window.meetforge.info() : { port: 3478, addresses: [] };
    S.info = info;
    $('lanHint').textContent = info.addresses.length ? `(your LAN address: ${info.addresses[0]}:${info.port})` : '';
    const saved = JSON.parse(localStorage.getItem('mf.prefs') || '{}');
    $('name').value = saved.name || ''; $('room').value = saved.room || '';
    $('server').value = saved.server || `ws://localhost:${info.port}`;

    console.log('MeetForge diag:', JSON.stringify({ os: info.platform, osCamera: info.camera, osMic: info.mic, secure: window.isSecureContext, hasMediaDevices: !!navigator.mediaDevices }));
    if (navigator.mediaDevices) console.log('devices:', JSON.stringify((await navigator.mediaDevices.enumerateDevices()).map((d) => d.kind + ':' + (d.label || '(no label)'))));
    S.raw = await getMedia();
    if (S.mediaErrors) for (const [k, e] of Object.entries(S.mediaErrors)) console.log(`${k} error:`, e.name, e.message);
    if (S.raw) {
      const v = S.raw.getVideoTracks()[0], a = S.raw.getAudioTracks()[0];
      S.hasVideo = !!v; S.hasAudio = !!a; S.audioTrack = a || null;
      if (v) {
        S.rawVideo.srcObject = new MediaStream([v]);
        await S.rawVideo.play().catch((e) => console.log('video play() failed:', e.name, e.message));
        console.log('video track:', JSON.stringify({ state: v.readyState, muted: v.muted, enabled: v.enabled, settings: v.getSettings() }));
        setTimeout(() => console.log('video element:', JSON.stringify({ w: S.rawVideo.videoWidth, h: S.rawVideo.videoHeight, ready: S.rawVideo.readyState, paused: S.rawVideo.paused, trackMuted: v.muted, trackState: v.readyState })), 2500);
        v.onmute = () => console.log('video track muted'); v.onended = () => console.log('video track ended');
      }
      if (a) {
        const clean = await Promise.race([setupNoise(a), new Promise((r) => setTimeout(() => { console.log('noise setup timed out'); r(null); }, 8000))]);
        if (clean) S.audioTrack = clean;
        else a.applyConstraints({ noiseSuppression: true }).catch(() => {});
      }
      if (S.audioTrack) watchAudio('local', new MediaStream([S.audioTrack]), (l) => { $('meterBar').style.height = Math.min(100, l * 400) + '%'; if (S.joined) setSpeaking('local', S.mic && l > 0.04); });
    }
    if (!S.hasVideo) { S.cam = false; { const e = S.mediaErrors && S.mediaErrors.video; const win = S.info && S.info.platform === 'win32' && S.info.camera === 'denied';
      toast('Camera unavailable: ' + (win ? 'Windows is blocking camera access — Settings → Privacy & security → Camera → turn on "Let desktop apps access your camera", then restart MeetForge' : (e && (MEDIA_ERR[e.name] || e.name + ' ' + e.message)) || 'no camera detected') + (S.info && S.info.camera ? ` [OS camera access: ${S.info.camera}]` : '')); } }
    if (!S.hasAudio) S.mic = false;
    S.outStream = S.out.captureStream(30);
    S.outTrack = S.outStream.getVideoTracks()[0];
    if (S.audioTrack) S.outStream.addTrack(S.audioTrack);
    buildChips(); refreshButtons();
  }

  function buildChips() {
    $('effectChips').innerHTML = FX.map(([k, l]) => `<button class="chip${k === S.effect ? ' active' : ''}" data-fx="${k}">${l}</button>`).join('');
    $('bFx').innerHTML = FX.map(([k, l]) => `<option value="${k}"${k === S.effect ? ' selected' : ''}>✨ ${l}</option>`).join('');
    $('bgChips').innerHTML = BGS.map(([k, l]) => `<button class="chip${k === S.bg ? ' active' : ''}" data-bg="${k}">${l}</button>`).join('');
    $('bBg').innerHTML = BGS.map(([k, l]) => `<option value="${k}"${k === S.bg ? ' selected' : ''}>🖼 ${l}</option>`).join('');
  }
  async function setBg(k) {
    if (k === 'custom') {
      $('bgFile').value = ''; $('bgFile').click(); buildChips(); return;
    }
    S.bg = k; buildChips();
    if (k !== 'none') { const ok = await ensureSegmenter(); if (!ok) toast('Virtual background unavailable'); }
  }
  $('bgFile').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => { S.customBg = img; setBg2('custom'); };
    img.src = URL.createObjectURL(f);
  };
  async function setBg2(k) { S.bg = k; buildChips(); if (!(await ensureSegmenter())) toast('Virtual background unavailable'); }
  $('bgChips').onclick = (e) => { const k = e.target.dataset.bg; if (k) setBg(k); };
  $('bBg').onchange = (e) => setBg(e.target.value);
  $('effectChips').onclick = (e) => { const k = e.target.dataset.fx; if (k) setEffect(k); };
  $('bFx').onchange = (e) => setEffect(e.target.value);
  function setEffect(k) { S.effect = k; S.lightWarned = false; buildChips(); }

  function refreshButtons() {
    const set = (id, on, iconOn, iconOff) => { const b = $(id); b.innerHTML = on ? iconOn : iconOff; b.classList.toggle('off', !on); };
    set('lMic', S.mic, ICON.mic, ICON.micOff); set('lCam', S.cam, ICON.cam, ICON.camOff);
    for (const id of ['lNc', 'bNc']) { const b = $(id); b.textContent = S.nc ? '🔇 AI' : '🔈 AI'; b.classList.toggle('off', !S.nc); b.title = 'AI noise cancellation: ' + (S.nc ? 'on' : 'off'); }
    set('bMic', S.mic, ICON.mic, ICON.micOff); set('bCam', S.cam, ICON.cam, ICON.camOff);
    $('bShare').innerHTML = ICON.share; $('bShare').classList.toggle('on', S.sharing);
    $('bHand').innerHTML = ICON.hand; $('bHand').classList.toggle('on', S.hand);
    $('bChat').innerHTML = ICON.chat; $('bLeave').innerHTML = ICON.leave;
    if (S.audioTrack) S.audioTrack.enabled = S.mic;
    const me = S.peers.get('local');
    if (me) { me.tile.classList.toggle('m', !S.mic); me.tile.classList.toggle('hand-up', S.hand); me.tile.classList.toggle('sharing', S.sharing); }
  }

  function toggleMic() { if (!S.hasAudio) return toast('No microphone available'); S.mic = !S.mic; refreshButtons(); broadcastState(); }
  function toggleCam() { if (!S.hasVideo) return toast('No camera available'); S.cam = !S.cam; refreshButtons(); broadcastState(); }
  $('lMic').onclick = $('bMic').onclick = toggleMic;
  $('lCam').onclick = $('bCam').onclick = toggleCam;
  $('bHand').onclick = () => { S.hand = !S.hand; refreshButtons(); broadcastState(); renderPeople(); };

  // ---- screen share
  async function startShare() {
    if (S.picking) return;
    S.picking = true;
    try {
      if (window.meetforge) {
        const list = await window.meetforge.sources();
        const id = await new Promise((res) => {
          let all = false;
          const render = () => {
            const shown = list.filter((s) => all || s.screen);
            $('sources').innerHTML = shown.map((s, i) => `${i === 0 || s.screen !== shown[i - 1].screen ? `<div class="srchead">${s.screen ? 'Entire screen' : 'Windows'}</div>` : ''}<button class="src" data-id="${s.id}"><img src="${s.thumb}"><span>${s.name.replace(/</g, '&lt;')}</span></button>`).join('')
              + (!all && list.some((s) => !s.screen) ? '<button class="srcmore" data-more="1">Share a single window instead…</button>' : '');
          };
          render();
          $('picker').hidden = false;
          $('sources').onclick = (e) => {
            if (e.target.dataset.more) { all = true; render(); return; }
            const b = e.target.closest('.src'); if (b) { $('picker').hidden = true; res(b.dataset.id); }
          };
          $('pickCancel').onclick = () => { $('picker').hidden = true; res(null); };
        });
        if (!id) return;
        await window.meetforge.pickSource(id);
      }
      if (window.meetforge) await window.meetforge.hideFromCapture(true);
      S.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      S.screenVideo.srcObject = S.screen; await S.screenVideo.play();
      S.screen.getVideoTracks()[0].onended = stopShare;
      S.sharing = true; refreshButtons(); broadcastState();
      if (S.outTrack) S.outTrack.contentHint = 'detail';
    } catch (e) { toast('Screen share cancelled'); if (window.meetforge) window.meetforge.hideFromCapture(false); } finally { S.picking = false; }
  }
  function stopShare() { if (S.screen) S.screen.getTracks().forEach((t) => t.stop()); S.screen = null; S.sharing = false; if (window.meetforge) window.meetforge.hideFromCapture(false); if (S.outTrack) S.outTrack.contentHint = 'motion'; refreshButtons(); broadcastState(); }
  $('bShare').onclick = () => (S.sharing ? stopShare() : startShare());
  $('stopShare').onclick = stopShare;

  // ---- tiles & people
  function addTile(id, name, local) {
    const tile = document.createElement('div');
    tile.className = 'tile' + (local ? ' local' : '');
    tile.innerHTML = `<div class="tag"><span class="muted">${ICON.micOff.replace('<svg', '<svg style="width:14px;height:14px"')}</span><span class="nm"></span></div><div class="hand">✋</div>`;
    tile.querySelector('.nm').textContent = name + (local ? ' (You)' : '');
    let media;
    if (local) media = S.out; else { media = document.createElement('video'); media.autoplay = true; media.playsInline = true; tile.insertAdjacentHTML('afterbegin', '<div class="waiting">Connecting…</div>'); }
    tile.prepend(media);
    $('grid').appendChild(tile);
    const p = { id, name, tile, media, hand: false, mic: true, cam: true, sharing: false, speaking: false };
    S.peers.set(id, p); layout(); renderPeople();
    return p;
  }
  function removePeer(id) {
    const p = S.peers.get(id); if (!p) return;
    p.pc && p.pc.close(); p.tile.remove(); analysers.delete(id); S.peers.delete(id);
    layout(); renderPeople(); toast(`${p.name} left`);
  }
  function layout() {
    const g = $('grid'); g.dataset.n = g.children.length;
    const pres = [...S.peers.values()].find((p) => p.sharing);
    g.classList.toggle('presenting', !!pres && g.children.length > 1);
    g.style.setProperty('--others', Math.max(1, g.children.length - 1));
    for (const p of S.peers.values()) p.tile.classList.toggle('presenter', p === pres);
    $('shareBar').hidden = !S.sharing;
  }
  function setSpeaking(id, on) { const p = S.peers.get(id); if (p && p.speaking !== on) { p.speaking = on; p.tile.classList.toggle('speaking', on); } }

  function renderPeople() {
    $('people').innerHTML = [...S.peers.values()].map((p) =>
      `<li><div class="avatar" style="background:hsl(${hue(p.name)} 60% 40%)">${initials(p.name)}</div><span style="flex:1">${p.name.replace(/</g, '&lt;')}${p.id === 'local' ? ' (You)' : ''}</span>${p.hand ? '✋' : ''}${p.mic === false ? '🔇' : ''}${p.sharing ? '🖥' : ''}</li>`).join('');
  }
  $('bChat').onclick = () => { $('panel').hidden = !$('panel').hidden; };
  $('panel').querySelector('.tabs').onclick = (e) => {
    const t = e.target.dataset.tab; if (!t) return;
    [...e.currentTarget.children].forEach((b) => b.classList.toggle('active', b === e.target));
    $('chatView').hidden = t !== 'chat'; $('people').hidden = t !== 'people';
  };

  // ---- chat
  function addMsg(name, text, me) {
    const d = document.createElement('div'); d.className = 'msg' + (me ? ' me' : '');
    const b = document.createElement('b'); b.textContent = me ? 'You' : name;
    const s = document.createElement('span'); s.textContent = text; d.append(b, s);
    $('messages').appendChild(d); $('messages').scrollTop = 1e9;
  }
  $('chatForm').onsubmit = (e) => {
    e.preventDefault(); const t = $('chatInput').value.trim(); if (!t) return;
    sig({ type: 'chat', data: t }); addMsg('', t, true); $('chatInput').value = '';
  };

  // ---- networking
  const sig = (m) => S.ws && S.ws.readyState === 1 && S.ws.send(JSON.stringify(m));
  const myState = () => ({ hand: S.hand, mic: S.mic, cam: S.cam, sharing: S.sharing });
  function broadcastState() { sig({ type: 'state', data: myState() }); const me = S.peers.get('local'); if (me) { Object.assign(me, myState()); renderPeople(); } layout(); }

  function makePeer(id, name) {
    const p = S.peers.get(id) || addTile(id, name, false);
    if (p.pc) return p;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    S.outStream.getTracks().forEach((t) => pc.addTrack(t, S.outStream));
    pc.onicecandidate = (e) => e.candidate && sig({ type: 'signal', to: id, data: { ice: e.candidate } });
    pc.ontrack = (e) => {
      console.log(`track from ${p.name}:`, e.track.kind, e.track.readyState);
      const stream = e.streams[0];
      if (p.media.srcObject !== stream) {
        p.media.srcObject = stream; p.tile.querySelector('.waiting')?.remove();
        watchAudio(id, stream, (l) => setSpeaking(id, p.mic !== false && l > 0.04));
      }
    };
    pc.oniceconnectionstatechange = () => console.log(`ice[${p.name}]:`, pc.iceConnectionState);
    pc.onconnectionstatechange = () => { console.log(`pc[${p.name}]:`, pc.connectionState); if (pc.connectionState === 'failed') toast(`Connection to ${p.name} failed`); };
    p.pc = pc; p.chain = Promise.resolve();
    return p;
  }

  async function handleSignal(from, data) {
    const p = S.peers.get(from); if (!p) return;
    makePeer(from, p.name);
    p.chain = p.chain.then(async () => {
      const pc = p.pc;
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); sig({ type: 'signal', to: from, data: { sdp: pc.localDescription } }); }
      } else if (data.ice) await pc.addIceCandidate(data.ice).catch(() => {});
    }).catch((e) => console.error('signal', e));
  }

  function onMessage(m) {
    switch (m.type) {
      case 'joined':
        S.myId = m.id;
        for (const peer of m.peers) {
          const p = makePeer(peer.id, peer.name);
          p.chain = p.chain.then(async () => { await p.pc.setLocalDescription(await p.pc.createOffer()); sig({ type: 'signal', to: peer.id, data: { sdp: p.pc.localDescription } }); });
        }
        broadcastState(); break;
      case 'peer': addTile(m.id, m.name, false); toast(`${m.name} joined`); broadcastState(); break;
      case 'left': removePeer(m.id); break;
      case 'signal': handleSignal(m.from, m.data); break;
      case 'chat': addMsg(m.name, m.data, false); if ($('panel').hidden) toast(`${m.name}: ${m.data.slice(0, 50)}`); break;
      case 'state': {
        const p = S.peers.get(m.from); if (!p) break;
        const was = p.hand; Object.assign(p, m.data);
        p.tile.classList.toggle('m', p.mic === false); p.tile.classList.toggle('hand-up', !!p.hand);
        if (p.hand && !was) toast(`${p.name} raised a hand ✋`);
        layout(); renderPeople(); break;
      }
    }
  }

  $('join').onclick = () => {
    const name = $('name').value.trim(), room = $('room').value.trim(), server = $('server').value.trim();
    if (!name || !room) { $('joinErr').textContent = 'Enter your name and a room.'; return; }
    $('joinErr').textContent = ''; $('join').disabled = true;
    localStorage.setItem('mf.prefs', JSON.stringify({ name, room, server }));
    S.name = name;
    let ws;
    try { ws = new WebSocket(server); } catch { $('joinErr').textContent = 'Invalid server address.'; $('join').disabled = false; return; }
    S.ws = ws;
    ws.onopen = () => {
      S.joined = true; S.startedAt = Date.now();
      $('lobby').hidden = true; $('meeting').hidden = false; $('roomName').textContent = room;
      addTile('local', name, true); refreshButtons();
      ws.send(JSON.stringify({ type: 'join', room, name }));
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onerror = () => { if (!S.joined) { $('joinErr').textContent = `Cannot reach ${server}`; $('join').disabled = false; } };
    ws.onclose = () => { if (S.joined) { toast('Disconnected from server'); } };
  };
  ['name', 'room', 'server'].forEach((id) => $(id).addEventListener('keydown', (e) => e.key === 'Enter' && $('join').click()));
  $('bLeave').onclick = () => { S.ws && S.ws.close(); location.reload(); };
  $('copyRoom').onclick = () => {
    const host = S.info && S.info.addresses[0] ? `ws://${S.info.addresses[0]}:${S.info.port}` : $('server').value;
    navigator.clipboard.writeText(`MeetForge room: ${$('roomName').textContent}\nServer: ${host}`).then(() => toast('Invite copied'));
  };
  window.addEventListener('keydown', (e) => {
    if (!S.joined || /INPUT|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
    if (e.key === 'm') toggleMic(); if (e.key === 'v') toggleCam();
  });

  init().catch((e) => { console.error(e); $('joinErr').textContent = 'Init failed: ' + e.message; });
  window.__mf = S; // debugging hook
})();
