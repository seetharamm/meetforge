const fs = require('fs');
const path = require('path');

(async () => {
  const wabt = await require('wabt')();
  const src = path.join(__dirname, '..', 'wasm', 'effects.wat');
  const mod = wabt.parseWat('effects.wat', fs.readFileSync(src, 'utf8'));
  mod.validate();
  const { buffer } = mod.toBinary({});
  fs.writeFileSync(path.join(__dirname, '..', 'wasm', 'effects.wasm'), Buffer.from(buffer));
  console.log(`effects.wasm built (${buffer.length} bytes)`);
})().catch((e) => { console.error(e); process.exit(1); });
