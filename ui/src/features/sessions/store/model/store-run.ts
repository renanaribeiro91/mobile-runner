import { KEPT_ACTIONS } from '../constants/use-store.constants.ts';
import type { Snapshot, StoreRun } from '../types/store.types';

export const firstRun: StoreRun = { run: 0, entries: [], info: null };

/** What is kept after one more read: the newest actions of this run, or nothing when the app started over. */
export const withActions = ({ run, entries }: StoreRun, snapshot: Snapshot, restarted: boolean): StoreRun => restarted
  ? { run: run + 1, entries: [], info: snapshot }
  : { run, entries: snapshot.actions.length ? [...entries, ...snapshot.actions].slice(-KEPT_ACTIONS) : entries, info: snapshot };
