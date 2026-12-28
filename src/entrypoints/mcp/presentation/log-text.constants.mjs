// @ts-check
export const SOURCE_UNMAPPED = 'Sem source map servido pelo app: as posições são do arquivo servido; procure pelo texto do erro ou pelo nome da função.';
export const LOGS_CHARS = 20000;
export const LOG_LINE_CHARS = 1500;
export const LOG_DETAIL_CHARS = 8000;
/** A script, style, font, image or source map answered with success, as the log writes a request. */
export const APP_FILE = /^GET (?:200|304) \S+\.(?:m?js|css|map|woff2?|ttf|otf|svg|png|jpe?g|gif|webp|ico)(?:\?\S*)?(?: |$)/i;
/** Filters that already say which lines are wanted: with one of them nothing is left out. */
export const PRECISE = new Set(['channel', 'search', 'method', 'host', 'statusMin', 'statusMax', 'failed']);
