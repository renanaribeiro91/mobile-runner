// @ts-check
/** A request belongs to the step before it for this long; what comes later was started by the app alone. */
export const CAUSED_MS = 10_000;
/** The page tells a request a moment after the tap that caused it, and the clocks round. */
export const SLACK_MS = 150;
/** The same thing told twice (by the app's bridge and by the phone) within this time is one. */
export const SAME_MS = 3000;
export const REQUESTS_SHOWN = 8;
export const BODY_CHARS = 500;
/** An object longer than this is cut in the file: a ticket is read by a person. */
export const OBJECT_CHARS = 4000;
export const PLACES = { camera: 'a câmera', gallery: 'a galeria', browser: 'o navegador', settings: 'os ajustes', files: 'os arquivos', home: 'a tela inicial do aparelho', other: 'outro app' };
export const ASSET = /\.(?:m?js|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|wasm|html?)$|^\/(?:assets|i18n|@|__|ng-cli-ws|sockjs-node|node_modules)/i;
/** Where the phone does not tell the moment the app closed, the Runner notices it up to this long after. */
export const CLOSED_MS = 25_000;
