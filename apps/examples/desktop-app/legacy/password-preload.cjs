const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("launchPassword", {
	submit: (values) => ipcRenderer.invoke("cline:launch-password", values),
});