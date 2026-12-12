const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  init: () => ipcRenderer.invoke('app:init'),
  saveKey: (key) => ipcRenderer.invoke('key:save', key),
  removeKey: () => ipcRenderer.invoke('key:remove'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  resetFolder: () => ipcRenderer.invoke('folder:reset'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  importPrompts: () => ipcRenderer.invoke('prompts:import'),
  openLink: (which) => ipcRenderer.invoke('link:open', which),
  openFile: (file) => ipcRenderer.invoke('file:open', file),
  revealFile: (file) => ipcRenderer.invoke('file:reveal', file),
  generate: (jobs) => ipcRenderer.invoke('generate:start', jobs),
  stop: () => ipcRenderer.invoke('generate:stop'),
  onProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('generate:progress', handler);
    return () => ipcRenderer.removeListener('generate:progress', handler);
  },
});
