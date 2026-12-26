import { invoke, onRunner } from '../../runner/model/runner';
import type { Watched } from '../types/device-watch.types';
const callbacks = new Map<() => void, string>();
let stopListening: (() => void) | undefined;

/** The platforms some open screen lists devices for: the core watches those and nothing else. */
const wanted = () => [...new Set([...callbacks.values()].filter((platform): platform is Watched => platform === 'android' || platform === 'ios'))];
const tell = () => { void invoke('devices.watch', { on: wanted().length > 0, platforms: wanted() }).catch(() => {}); };

/** Tells the screen when a device of its platform is plugged in or out; the core watches only while some screen asks, and only for the platforms asked. @returns the way to stop asking */
export function watchDevices(callback: () => void, platform: string) {
  callbacks.set(callback, platform);
  if (callbacks.size === 1) stopListening = onRunner('devices.changed', () => { for (const item of callbacks.keys()) item(); });
  tell();
  return () => {
    callbacks.delete(callback);
    if (!callbacks.size) { stopListening?.(); stopListening = undefined; }
    tell();
  };
}
