// 独立预览进程，不加载桌面主进程、preload、账号或任务数据。
const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');

app.setPath('userData', path.resolve(__dirname, '../../.runtime/notebook-preview'));
const overlay = dark => ({
  color: '#00000000', symbolColor: dark ? '#f3f3f4' : '#191a1c', height: 46
});
let main, dark=false;
const chrome = {
  titleBarStyle: 'hidden', titleBarOverlay: overlay(false),
  icon: path.resolve(__dirname, '../../build/icon.png'),
  webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
};
app.on('browser-window-created', (_, win) => {
  const page = win.webContents;
  page.on('did-change-theme-color', (_, color) => {
    dark = color?.toLowerCase() === '#16151b';
    win.setTitleBarOverlay(overlay(dark));
  });
  page.on('will-navigate', e => e.preventDefault());
  page.setWindowOpenHandler(({ url }) => {
    if (url !== 'about:blank' || win !== main) return { action: 'deny' };
    return { action: 'allow', overrideBrowserWindowOptions: {
      ...chrome, titleBarOverlay: overlay(dark), minWidth: 480, minHeight: 420
    }};
  });
});
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  main = new BrowserWindow({
    ...chrome, width: 1440, height: 900, minWidth: 960, minHeight: 600,
    useContentSize: true, show: false
  });
  main.once('ready-to-show', () => main.show());
  main.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
