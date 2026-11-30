const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("captureSpike", {
  append: (name, bytes) => ipcRenderer.invoke("spike:append", name, bytes),
  read: name => ipcRenderer.invoke("spike:read", name),
  finish: report => ipcRenderer.invoke("spike:finish", report),
});
