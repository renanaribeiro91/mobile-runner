// Loaded by every Electron the UI tests open (playwright.config.mjs): the windows stay painted but invisible, and never take the person's focus, mouse or Dock.
if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron');
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MacWebContentsOcclusion');
  // Playwright asks for no secret store at all, which the Runner refuses on Linux: there the tests use the system's, as a person does.
  if (process.platform === 'linux') app.commandLine.removeSwitch('password-store');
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
  // Linux stops drawing a window with no opacity at all (one frame a second), so there it keeps the least that still draws.
  const unseen = process.platform === 'linux' ? 0.01 : 0;
  app.on('browser-window-created', (_event, window) => { window.setOpacity(unseen); window.setIgnoreMouseEvents(true); });
}
