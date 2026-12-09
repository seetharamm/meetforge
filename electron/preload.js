const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('meetforge', {
  wasm: () => ipcRenderer.invoke('wasm'),
  info: () => ipcRenderer.invoke('info'),
  sources: () => ipcRenderer.invoke('sources'),
  hideFromCapture: (on) => ipcRenderer.invoke('hide-from-capture', on),
  pickSource: (id) => ipcRenderer.invoke('pick-source', id),
});
