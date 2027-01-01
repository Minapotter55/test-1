const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clientproDesktop', {
  prefs:()=>ipcRenderer.sendSync('prefs'),
  device:(a,b)=>ipcRenderer.invoke('device',a,b), onError:f=>ipcRenderer.on('mirror-error',()=>f()),
  load: () => ipcRenderer.sendSync('load'),
  save: json => ipcRenderer.sendSync('save', json),
  savePhotos: json => ipcRenderer.invoke('save-photos', json),
  saveFile: (name, text) => ipcRenderer.invoke('save-file', name, text),
  savePdf: name => ipcRenderer.invoke('save-pdf', name),
  openBackups: () => ipcRenderer.invoke('open-backups'),
});
