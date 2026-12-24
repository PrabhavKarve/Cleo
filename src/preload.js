const { contextBridge, ipcRenderer } = require('electron');
const on = (channel) => (fn) => { ipcRenderer.on(channel, (_e, data) => fn(data)); };

contextBridge.exposeInMainWorld('cleo', {
  ask: (id, text) => ipcRenderer.send('ask', { id, text }),
  stop: () => ipcRenderer.send('stop'),
  rememberReaction: line => ipcRenderer.send('reaction', line),
  speak: (id, text) => ipcRenderer.send('speak', { id, text }),
  answerApproval: (id, ok) => ipcRenderer.send('approval:answer', { id, ok }),
  hush: () => ipcRenderer.send('hush'),
  transcribe: (id, samples, warm = true) => ipcRenderer.send('transcribe', { id, samples, warm }),
  appear: () => ipcRenderer.send('appear'),
  hit: (over) => ipcRenderer.send('hit', over),
  drag: (active) => ipcRenderer.send('drag', active),
  restart: () => ipcRenderer.send('restart'),
  quit: () => ipcRenderer.send('quit'),
  getArt: () => ipcRenderer.invoke('art'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  onReply: on('reply'), onGesture: on('gesture'), onApproval: on('approval'), onVoice: on('voice'), onCursor: on('cursor'),
  onHearing: on('hearing'), onListen: on('listen'), onSettings: on('settings'),
  onOpenSettings: on('open-settings'), onCleared: on('cleared'),
});
