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
  S.rawVideo.muted = true; S.rawVideo.playsInline = true;
  S.screenVideo.muted = true; S.screenVideo.playsInline = true;
  const ctx = S.out.getContext('2d', { willReadFrequently: true });

  const toast = (t) => { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600); };
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  const hue = (n) => [...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

  // ---- audio analysis (speaking indicators + meter)
  let ac; const analysers = new Map();
  function watchAudio(key, stream, onLevel) {
    if (!stream || !stream.getAudioTracks().length) return;
    ac = ac || new AudioContext();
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
    } else if (S.hasVideo && S.cam && S.rawVideo.videoWidth) {
      setSize(640, 360);
      ctx.drawImage(S.rawVideo, 0, 0, 640, 360);
      const needFx = S.effect !== 'none', checkLight = tick % 45 === 0;
      if (needFx || checkLight) {
        const img = ctx.getImageData(0, 0, 640, 360);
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
  setInterval(() => {
    fpsText = `${frames} fps · ${(procMs / Math.max(frames, 1)).toFixed(1)} ms/frame${S.effect !== 'none' ? ' · WASM' : ''}`;
    $('fps').textContent = fpsText; frames = 0; procMs = 0;
    if (S.joined) { const s = Math.floor((Date.now() - S.startedAt) / 1000); $('clock').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
  }, 1000);

  async function getMedia() {
    const tries = [{ video: { width: 1280, height: 720 }, audio: { echoCancellation: true, noiseSuppression: true } }, { audio: true }, { video: true }];
    for (const c of tries) {
      try { return await navigator.mediaDevices.getUserMedia(c); } catch { /* try next */ }
    }
    return null;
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

    S.raw = await getMedia();
    if (S.raw) {
      const v = S.raw.getVideoTracks()[0], a = S.raw.getAudioTracks()[0];
      S.hasVideo = !!v; S.hasAudio = !!a; S.audioTrack = a || null;
      if (v) { S.rawVideo.srcObject = new MediaStream([v]); await S.rawVideo.play().catch(() => {}); }
      if (a) watchAudio('local', S.raw, (l) => { $('meterBar').style.height = Math.min(100, l * 400) + '%'; if (S.joined) setSpeaking('local', S.mic && l > 0.04); });
    }
    if (!S.hasVideo) { S.cam = false; toast('No camera found — joining with an avatar'); }
    if (!S.hasAudio) S.mic = false;
    S.outStream = S.out.captureStream(30);
    if (S.audioTrack) S.outStream.addTrack(S.audioTrack);
    buildChips(); refreshButtons();
  }

  function buildChips() {
    $('effectChips').innerHTML = FX.map(([k, l]) => `<button class="chip${k === S.effect ? ' active' : ''}" data-fx="${k}">${l}</button>`).join('');
    $('bFx').innerHTML = FX.map(([k, l]) => `<option value="${k}"${k === S.effect ? ' selected' : ''}>✨ ${l}</option>`).join('');
  }
  $('effectChips').onclick = (e) => { const k = e.target.dataset.fx; if (k) setEffect(k); };
  $('bFx').onchange = (e) => setEffect(e.target.value);
  function setEffect(k) { S.effect = k; S.lightWarned = false; buildChips(); }

  function refreshButtons() {
    const set = (id, on, iconOn, iconOff) => { const b = $(id); b.innerHTML = on ? iconOn : iconOff; b.classList.toggle('off', !on); };
    set('lMic', S.mic, ICON.mic, ICON.micOff); set('lCam', S.cam, ICON.cam, ICON.camOff);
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
    try {
      if (window.meetforge) {
        const list = await window.meetforge.sources();
        const id = await new Promise((res) => {
          $('sources').innerHTML = list.map((s) => `<button class="src" data-id="${s.id}"><img src="${s.thumb}"><span>${s.name.replace(/</g, '&lt;')}</span></button>`).join('');
          $('picker').hidden = false;
          $('sources').onclick = (e) => { const b = e.target.closest('.src'); if (b) { $('picker').hidden = true; res(b.dataset.id); } };
          $('pickCancel').onclick = () => { $('picker').hidden = true; res(null); };
        });
        if (!id) return;
        await window.meetforge.pickSource(id);
      }
      S.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      S.screenVideo.srcObject = S.screen; await S.screenVideo.play();
      S.screen.getVideoTracks()[0].onended = stopShare;
      S.sharing = true; refreshButtons(); broadcastState();
    } catch (e) { toast('Screen share cancelled'); }
  }
  function stopShare() { if (S.screen) S.screen.getTracks().forEach((t) => t.stop()); S.screen = null; S.sharing = false; refreshButtons(); broadcastState(); }
  $('bShare').onclick = () => (S.sharing ? stopShare() : startShare());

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
  function layout() { $('grid').dataset.n = $('grid').children.length; }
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
  function broadcastState() { sig({ type: 'state', data: myState() }); const me = S.peers.get('local'); if (me) { Object.assign(me, myState()); renderPeople(); } }

  function makePeer(id, name) {
    const p = S.peers.get(id) || addTile(id, name, false);
    if (p.pc) return p;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    S.outStream.getTracks().forEach((t) => pc.addTrack(t, S.outStream));
    pc.onicecandidate = (e) => e.candidate && sig({ type: 'signal', to: id, data: { ice: e.candidate } });
    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (p.media.srcObject !== stream) {
        p.media.srcObject = stream; p.tile.querySelector('.waiting')?.remove();
        watchAudio(id, stream, (l) => setSpeaking(id, p.mic !== false && l > 0.04));
      }
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') toast(`Connection to ${p.name} failed`); };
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
        renderPeople(); break;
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
