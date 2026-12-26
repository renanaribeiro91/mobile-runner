// @ts-check
/** The values to hide, with the lines of one that spans several (a certificate, a key): its lines reach the output in separate reads. @param {string[]} values */
export const withSecretLines = values => values.flatMap(value => value.includes('\n') ? [value, ...value.split(/\r?\n/).filter(piece => piece.trim().length >= 4)] : [value]);
