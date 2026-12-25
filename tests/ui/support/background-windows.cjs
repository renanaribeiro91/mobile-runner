// Loaded by every Electron the UI tests open (playwright.config.mjs): the windows stay painted but invisible, and never take the person's focus, mouse or Dock.
if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron');
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MacWebContentsOcclusion');
  const { showInactive, maximize } = BrowserWindow.prototype;
  const fullScreen = new WeakSet();
  // Electron's own answer is an error box on the person's screen that holds the process: a test ends and says why in its output instead.
  process.on('uncaughtException', error => { console.error(error); app.exit(1); });
  BrowserWindow.prototype.show = function () { showInactive.call(this); };
  BrowserWindow.prototype.focus = function () {};
  BrowserWindow.prototype.maximize = function () { showInactive.call(this); maximize.call(this); };
  // The system's full screen switches the person to another desktop: here it is only the window's state.
  BrowserWindow.prototype.setFullScreen = function (on) { fullScreen[on ? 'add' : 'delete'](this); this.emit(on ? 'enter-full-screen' : 'leave-full-screen'); };
  BrowserWindow.prototype.isFullScreen = function () { return fullScreen.has(this); };
  app.focus = () => {};
  app.on('browser-window-created', (_event, window) => { window.setOpacity(0); window.setIgnoreMouseEvents(true); });
}
