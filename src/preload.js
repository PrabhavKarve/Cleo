const { contextBridge, ipcRenderer } = require('electron');
const on = (channel) => (fn) => { ipcRenderer.on(channel, (_e, data) => fn(data)); };

contextBridge.exposeInMainWorld('cleo', {
  ask: (id, text) => ipcRenderer.send('ask', { id, text }),
  stop: () => ipcRenderer.send('stop'),
  speak: (id, text) => ipcRenderer.send('speak', { id, text }),
  hush: () => ipcRenderer.send('hush'),
  transcribe: (id, samples) => ipcRenderer.send('transcribe', { id, samples }),
  hit: (over) => ipcRenderer.send('hit', over),
  drag: (active) => ipcRenderer.send('drag', active),
  getArt: () => ipcRenderer.invoke('art'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  onReply: on('reply'), onVoice: on('voice'), onCursor: on('cursor'),
  onHearing: on('hearing'), onListen: on('listen'), onSettings: on('settings'),
  onOpenSettings: on('open-settings'), onCleared: on('cleared'),
});
