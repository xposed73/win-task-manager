const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
	getProcesses: () => ipcRenderer.invoke('get-processes'),
	killProcess: (pid) => ipcRenderer.invoke('kill-process', pid),
	getServices: () => ipcRenderer.invoke('get-services'),
	serviceAction: ({ name, op }) => ipcRenderer.invoke('service-action', { name, op }),
});
