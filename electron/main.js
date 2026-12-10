const { app, BrowserWindow, systemPreferences, session, desktopCapturer, ipcMain, protocol, net } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { createSignalingServer } = require('../server/signaling');

const PORT = Number(process.env.MEETFORGE_PORT || 3478);
const ROOT = path.join(__dirname, '..');
let server;

// app:// gives the renderer a real origin so fetch(), ES modules, WASM and AudioWorklets work (file:// blocks them).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
// Real LAN IPs in ICE candidates; mDNS-obfuscated ones often fail to resolve between machines (especially on Windows).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.json': 'application/json',
};

function serveApp(req) {
  const rel = decodeURIComponent(new URL(req.url).pathname);
  const file = path.normalize(path.join(ROOT, rel));
  const allowed = ['renderer', 'wasm'].some((d) => file.startsWith(path.join(ROOT, d) + path.sep));
  if (!allowed) return new Response('Forbidden', { status: 403 });
  return net.fetch(pathToFileURL(file).toString()).then((res) => new Response(res.body, {
    status: res.status,
    headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' },
  }));
}

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0d14',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  // Mirror renderer console output into the terminal so camera problems are visible.
  win.webContents.on('console-message', (e) => console.log('[renderer]', e.message));
  win.loadURL('app://meetforge/renderer/index.html');
}

app.whenReady().then(() => {
  protocol.handle('app', serveApp);
  try { server = createSignalingServer({ port: PORT }); }
  catch (e) { console.error('signaling failed', e); }

  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) =>
    cb(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write'].includes(perm)));

  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['media', 'display-capture', 'fullscreen'].includes(perm));

  // Screen share: let the renderer pick a source via IPC, fall back to the first screen.
  let pendingSource = null;
  ipcMain.handle('sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
    const own = BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId());
    return list
      .filter((s) => s.id.startsWith('screen:') || (s.name.trim() && !s.thumbnail.isEmpty() && s.thumbnail.getSize().width > 1 && !own.includes(s.id)))
      .sort((a, b) => b.id.startsWith('screen:') - a.id.startsWith('screen:'))
      .map((s) => ({ id: s.id, name: s.name, screen: s.id.startsWith('screen:'), thumb: s.thumbnail.toDataURL() }));
  });
  // Keeps MeetForge out of screen captures so sharing the whole screen doesn't show an endless mirror of itself.
  ipcMain.handle('hide-from-capture', (_e, on) => win.setContentProtection(!!on));
  ipcMain.handle('pick-source', (_e, id) => { pendingSource = id; });
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const src = list.find((s) => s.id === pendingSource) || list[0];
    pendingSource = null;
    src ? cb({ video: src }) : cb({});
  });

  ipcMain.handle('wasm', () => fs.readFileSync(path.join(__dirname, '..', 'wasm', 'effects.wasm')));
  ipcMain.handle('info', () => ({ port: PORT, addresses: lanAddresses(), platform: process.platform, camera: systemPreferences.getMediaAccessStatus('camera'), mic: systemPreferences.getMediaAccessStatus('microphone') }));
  // macOS shows its own prompt; Windows has none (access is controlled in Settings → Privacy).
  if (process.platform === 'darwin') { systemPreferences.askForMediaAccess('camera').catch(() => {}); systemPreferences.askForMediaAccess('microphone').catch(() => {}); }
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('window-all-closed', () => {
  if (server) server.close();
  if (process.platform !== 'darwin') app.quit();
});
