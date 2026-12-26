// @ts-check
import { ALL } from 'node:dns';

/** The two addresses of this computer, as they are written in a URL: a dev server may listen on either. */
export const LOOPBACKS = ['127.0.0.1', '[::1]'];
/**
 * Where to connect for a server that said "localhost". Off Windows, Node drops ::1 from it on a computer with no IPv6 network
 * (common on Linux) even when that is where the server listens; any hint of ours replaces the one that does it.
 */
export const LOCALHOST = { host: 'localhost', hints: ALL };
