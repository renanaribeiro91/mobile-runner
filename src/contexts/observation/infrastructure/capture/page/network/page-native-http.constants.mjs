/** Watches Capacitor's bridge, there already or yet to come. */
export const watchBridgeScript = `  if (window.Capacitor) watchBridge(window.Capacitor);
  else { var held; try { Object.defineProperty(window, 'Capacitor', { configurable: true, enumerable: true, get: function () { return held; }, set: function (value) { held = value; watchBridge(value); } }); } catch (e) {} }
`;
