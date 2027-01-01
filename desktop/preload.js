const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clientproDesktop', {
  load: () => ipcRenderer.sendSync('load'),
  save: json => ipcRenderer.invoke('save', json),
  savePhotos: json => ipcRenderer.invoke('save-photos', json),
  saveFile: (name, text) => ipcRenderer.invoke('save-file', name, text),
  savePdf: name => ipcRenderer.invoke('save-pdf', name),
  openBackups: () => ipcRenderer.invoke('open-backups'),
});
