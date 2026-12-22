// Electron as a plain browser (no preload): UI specs that stub window.runner load the dev server in it.
const { app, BrowserWindow } = require('electron');
const { mkdtempSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// What the page remembers (localStorage) lives in a folder of its own: a spec never inherits the choices an earlier one left behind.
const userData = mkdtempSync(path.join(os.tmpdir(), 'mr-ui-'));
app.setPath('userData', userData);
app.whenReady().then(() => { const window = new BrowserWindow({ width: 1280, height: 900, show: false }); window.show(); return window.loadURL('about:blank'); });
app.on('window-all-closed', () => app.quit());
app.on('quit', () => { try { rmSync(userData, { recursive: true, force: true }); } catch { /* the folder is in the temporary directory */ } });
