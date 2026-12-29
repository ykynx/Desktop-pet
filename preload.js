const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('set-ignore', ignore),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragEnd: () => ipcRenderer.send('drag:end'),
  onPaused: (callback) => ipcRenderer.on('paused', (_event, paused) => callback(paused)),
  onIdle: (callback) => ipcRenderer.on('idle-state', (_event, value) => callback(value)),
  onTired: (callback) => ipcRenderer.on('tired-state', (_event, value) => callback(value)),
  onReaction: (callback) => ipcRenderer.on('reaction', (_event, state) => callback(state)),
  setChatOpen: (open) => ipcRenderer.send('chat:window', open),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (payload) => ipcRenderer.invoke('settings:save', payload),
  chatSend: (text) => ipcRenderer.invoke('chat:send', text),
  chatReset: () => ipcRenderer.invoke('chat:reset'),
  onChatChunk: (callback) => ipcRenderer.on('chat:chunk', (_event, piece) => callback(piece)),
  pcKeyword: (text) => ipcRenderer.invoke('pc:keyword', text),
  pcRequest: (action) => ipcRenderer.invoke('pc:request', action),
  pcConfirm: (id, ok) => ipcRenderer.invoke('pc:confirm-respond', id, ok),
  onPcMessage: (callback) => ipcRenderer.on('pc:message', (_event, text) => callback(text)),
  onPcConfirm: (callback) => ipcRenderer.on('pc:confirm', (_event, payload) => callback(payload)),
  onTimerDone: (callback) => ipcRenderer.on('timer-done', (_event, info) => callback(info))
});
