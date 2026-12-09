const { WebSocketServer } = require('ws');

// Rooms of peers; the server only relays signaling + chat, media is peer-to-peer.
function createSignalingServer({ port = 3478, host = '0.0.0.0' } = {}) {
  const wss = new WebSocketServer({ port, host });
  const rooms = new Map(); // room -> Map(id -> {ws,name})
  let seq = 0;

  const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

  wss.on('connection', (ws) => {
    const id = 'p' + (++seq).toString(36) + Math.random().toString(36).slice(2, 6);
    let room = null;

    const leave = () => {
      if (!room) return;
      const peers = rooms.get(room);
      peers.delete(id);
      for (const p of peers.values()) send(p.ws, { type: 'left', id });
      if (!peers.size) rooms.delete(room);
      room = null;
    };

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type === 'join' && !room) {
        room = String(m.room || 'main').slice(0, 64);
        const name = String(m.name || 'Guest').slice(0, 40);
        if (!rooms.has(room)) rooms.set(room, new Map());
        const peers = rooms.get(room);
        send(ws, { type: 'joined', id, peers: [...peers].map(([pid, p]) => ({ id: pid, name: p.name })) });
        for (const p of peers.values()) send(p.ws, { type: 'peer', id, name });
        peers.set(id, { ws, name });
      } else if (room && m.type === 'signal') {
        const t = rooms.get(room).get(m.to);
        if (t) send(t.ws, { type: 'signal', from: id, data: m.data });
      } else if (room && (m.type === 'chat' || m.type === 'state')) {
        const name = rooms.get(room).get(id).name;
        for (const [pid, p] of rooms.get(room)) {
          if (pid !== id) send(p.ws, { type: m.type, from: id, name, data: m.data });
        }
      }
    });
    ws.on('close', leave);
    ws.on('error', leave);
  });

  return {
    wss,
    port: () => wss.address().port,
    close: () => new Promise((r) => { wss.clients.forEach((c) => c.terminate()); wss.close(r); }),
  };
}

module.exports = { createSignalingServer };

if (require.main === module) {
  const port = Number(process.env.PORT || 3478);
  createSignalingServer({ port });
  console.log(`MeetForge signaling on ws://0.0.0.0:${port}`);
}
