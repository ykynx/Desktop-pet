const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('set-ignore', ignore),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragEnd: () => ipcRenderer.send('drag:end'),
  onPaused: (callback) => ipcRenderer.on('paused', (_event, paused) => callback(paused)),
  onIdle: (callback) => ipcRenderer.on('idle-state', (_event, value) => callback(value)),
  onTired: (callback) => ipcRenderer.on('tired-state', (_event, value) => callback(value)),
  onReaction: (callback) => ipcRenderer.on('reaction', (_event, state) => callback(state))
});
