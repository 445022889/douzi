import { clipboard, contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('doubaoDesktop', {
  isElectron: true,
  getDesktopInfo: () => ipcRenderer.invoke('desktop:get-desktop-info'),
  createTabSession: (payload) => ipcRenderer.invoke('desktop:create-tab-session', payload),
  createLoginSession: (payload) => ipcRenderer.invoke('desktop:create-login-session', payload),
  closeTabSession: (tabId) => ipcRenderer.invoke('desktop:close-tab-session', tabId),
  syncTabCookies: (tabId) => ipcRenderer.invoke('desktop:sync-tab-cookies', tabId),
  clearCache: () => ipcRenderer.invoke('desktop:clear-cache'),
  setActiveTab: (tabId, bounds) => ipcRenderer.invoke('desktop:set-active-tab', tabId, bounds),
  updateBrowserBounds: (bounds) => ipcRenderer.invoke('desktop:update-browser-bounds', bounds),
  reloadTab: (tabId) => ipcRenderer.invoke('desktop:reload-tab', tabId),
  windowControl: (action) => ipcRenderer.invoke('desktop:window-control', action),
  writeClipboardText: (text) => clipboard.writeText(String(text ?? '')),
  onTabEvent: (handler) => {
    const listener = (_event, payload) => handler?.(payload);
    ipcRenderer.on('desktop:tab-event', listener);
    return () => ipcRenderer.removeListener('desktop:tab-event', listener);
  },
});
