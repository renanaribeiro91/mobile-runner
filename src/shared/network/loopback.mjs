// @ts-check
import { LOOPBACKS } from './loopback.constants.mjs';

/** Asks a server of this computer on whichever loopback it listens: `localhost` alone can miss ::1. @param {string} url @param {RequestInit} [options] */
export async function fetchLocal(url, options) {
  const address = new URL(url);
  if (address.hostname !== 'localhost') return fetch(url, options);
  let failure;
  for (const host of LOOPBACKS) {
    address.hostname = host;
    try { return await fetch(address, options); } catch (error) { failure = error; }
  }
  throw failure;
}
