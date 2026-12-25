// @ts-check

/** @typedef {{ width: number, height: number }} Size */

/** The points of a touch (`at`, `to`, `path`), given on a picture of the screen, measured on the device's own screen. @param {any} args @param {Size} picture @param {Size} screen */
export function onDevice(args, picture, screen) {
  if (picture.width === screen.width && picture.height === screen.height) return args;
  const place = (/** @type {any} */ point) => ({ ...point, x: Math.round(point.x * screen.width / picture.width), y: Math.round(point.y * screen.height / picture.height) });
  return { ...args, at: place(args.at), ...(args.to && typeof args.to === 'object' ? { to: place(args.to) } : {}), ...(args.path ? { path: args.path.map(place) } : {}) };
}
