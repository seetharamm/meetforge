const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { loadEffects } = require('../renderer/effects');
const { createSignalingServer } = require('../server/signaling');

const img = (w, h, fill) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { data, width: w, height: h };
};

test('wasm effects', async () => {
  const fx = await loadEffects(fs.readFileSync(path.join(__dirname, '..', 'wasm', 'effects.wasm')));

  let a = img(4, 4, [200, 100, 50, 255]);
  fx.apply('invert', a);
  assert.deepStrictEqual([...a.data.slice(0, 4)], [55, 155, 205, 255]);

  a = img(4, 4, [255, 0, 0, 255]);
  fx.apply('grayscale', a);
  assert.strictEqual(a.data[0], a.data[1]);
  assert.strictEqual(a.data[0], 76);

  a = img(4, 4, [250, 10, 10, 255]);
  fx.apply('bright', a, { delta: 40 });
  assert.deepStrictEqual([...a.data.slice(0, 3)], [255, 50, 50]);

  a = img(4, 4, [100, 100, 100, 255]);
  assert.strictEqual(fx.avgLuma(a), 100);

  // blur: a bright pixel on black spreads, total energy roughly conserved, flat areas unchanged
  const w = 16, h = 16;
  a = img(w, h, [0, 0, 0, 255]);
  a.data.set([255, 255, 255, 255], (8 * w + 8) * 4);
  fx.apply('blur', a, { radius: 2 });
  assert.ok(a.data[(8 * w + 8) * 4] < 255 && a.data[(8 * w + 8) * 4] > 0);
  assert.ok(a.data[(8 * w + 9) * 4] > 0);
  assert.strictEqual(a.data[0], 0);
  assert.strictEqual(a.data[3], 255);
  let flat = img(w, h, [90, 90, 90, 255]);
  fx.apply('blur', flat, { radius: 3 });
  assert.ok([...flat.data].every((v, i) => (i % 4 === 3 ? v === 255 : v === 90)));
});

test('signaling rooms relay', async () => {
  const srv = createSignalingServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => srv.wss.on('listening', r));
  const url = `ws://127.0.0.1:${srv.port()}`;
  const open = (name, room = 'r1') => new Promise((res) => {
    const ws = new WebSocket(url); const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d)));
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'join', room, name })); res({ ws, msgs }); });
  });
  const wait = () => new Promise((r) => setTimeout(r, 80));

  const A = await open('Ann'); await wait();
  const B = await open('Bob'); const C = await open('Cat', 'other'); await wait();
  const aId = A.msgs[0].id, bJoined = B.msgs[0];
  assert.deepStrictEqual(bJoined.peers.map((p) => p.name), ['Ann']);
  assert.strictEqual(A.msgs.find((m) => m.type === 'peer').name, 'Bob');
  assert.deepStrictEqual(C.msgs[0].peers, []);

  B.ws.send(JSON.stringify({ type: 'signal', to: aId, data: { sdp: 'x' } }));
  B.ws.send(JSON.stringify({ type: 'chat', data: 'hello' }));
  await wait();
  assert.deepStrictEqual(A.msgs.find((m) => m.type === 'signal').data, { sdp: 'x' });
  assert.strictEqual(A.msgs.find((m) => m.type === 'chat').data, 'hello');
  assert.ok(!C.msgs.some((m) => m.type === 'chat'));

  B.ws.close(); await wait();
  assert.ok(A.msgs.some((m) => m.type === 'left'));
  A.ws.close(); C.ws.close();
  await srv.close();
});
