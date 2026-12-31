const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('parser', {
  onJob: (handler) => ipcRenderer.once('parser:job', (_event, job) => handler(job)),
  ready: () => ipcRenderer.send('parser:ready'),
  done: (outcome) => ipcRenderer.send('parser:done', outcome),
})
