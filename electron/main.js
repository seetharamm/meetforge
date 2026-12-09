const { app, BrowserWindow, session, desktopCapturer, ipcMain } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { createSignalingServer } = require('../server/signaling');

const PORT = Number(process.env.MEETFORGE_PORT || 3478);
let server;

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
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  try { server = createSignalingServer({ port: PORT }); }
  catch (e) { console.error('signaling failed', e); }

  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) =>
    cb(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write'].includes(perm)));

  // Screen share: let the renderer pick a source via IPC, fall back to the first screen.
  let pendingSource = null;
  ipcMain.handle('sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
    return list.map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('pick-source', (_e, id) => { pendingSource = id; });
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const src = list.find((s) => s.id === pendingSource) || list[0];
    pendingSource = null;
    src ? cb({ video: src }) : cb({});
  });

  ipcMain.handle('wasm', () => fs.readFileSync(path.join(__dirname, '..', 'wasm', 'effects.wasm')));
  ipcMain.handle('info', () => ({ port: PORT, addresses: lanAddresses() }));
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('window-all-closed', () => {
  if (server) server.close();
  if (process.platform !== 'darwin') app.quit();
});
