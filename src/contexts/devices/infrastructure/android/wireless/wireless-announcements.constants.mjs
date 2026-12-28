// @ts-check
export const MDNS = { host: '224.0.0.251', port: 5353 };
export const SERVICES = { connect: '_adb-tls-connect', pairing: '_adb-tls-pairing' };
/** A phone with its screen off may miss the first question. */
export const ASK_AT_MS = [0, 300, 700, 1200];
export const LISTEN_MS = 2000;
/** The question made to the whole network comes back to whoever listens at once: past this, the listener is deaf. */
export const DEAF_MS = 200;
/** Between one deaf listener traded for another and the next, doubled each time up to the last: closing one holds the program, and one macOS did not allow stays deaf. */
export const TRADE_AGAIN_MS = 5000;
export const TRADE_MOST_MS = 300_000;
/** After the first answer, how long the other phones have to give theirs. */
export const OTHERS_MS = 200;
export const SRV = 33;
