// Narrow bridge between the page and the native side. Matches CinevyxNativeBridge in packages/platform.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('cinevyxNative', {
  platform: 'windows',
  pathForFile: (file) => webUtils.getPathForFile(file),
  probe: (path) => ipcRenderer.invoke('cinevyx:probe', path),
  reveal: (path) => ipcRenderer.invoke('cinevyx:reveal', path),
  encoders: () => ipcRenderer.invoke('cinevyx:encoders'),
});
