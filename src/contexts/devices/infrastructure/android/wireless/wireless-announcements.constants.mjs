// @ts-check
export const MDNS = { host: '224.0.0.251', port: 5353 };
export const SERVICES = { connect: '_adb-tls-connect', pairing: '_adb-tls-pairing' };
/** A phone with its screen off may miss the first question. */
export const ASK_AT_MS = [0, 300, 700, 1200];
export const LISTEN_MS = 2000;
/** After the first answer, how long the other phones have to give theirs. */
export const OTHERS_MS = 200;
export const SRV = 33;
