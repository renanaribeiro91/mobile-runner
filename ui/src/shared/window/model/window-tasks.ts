import { invoke, onRunner } from '../../runner/model/runner';
import { useEffect, useRef } from 'react';
import { errorOf, failure } from '../../runner/model/runner-error';
import { WAIT_MS } from '../constants/window-tasks.constants.ts';
import type { Payload, Task, Handler } from '../types/window-tasks.types';

const handlers = new Map<string, Handler>();
let waiting: Task[] = [];

const keyOf = ({ task, payload }: Task) => typeof payload.sessionId === 'string' ? `${task}:${payload.sessionId}` : task;
async function run(item: Task, handler: Handler) {
  const answer = await handler(item.payload).then(result => ({ ok: true, result: result ?? {} }), error => { const { code, reason } = errorOf(error); return { ok: false, code, ...(reason ? { reason } : {}) }; });
  await invoke('task.done', { id: item.id, ...answer }).catch(() => {});
}

/** The core asks the window for something only it can do: `open` brings up the screen that does it, and the task waits there until that screen is ready to answer. */
export function listenToTasks(open: (task: string, payload: Payload) => void) {
  return onRunner('window.task', payload => {
    const item = payload as unknown as Task;
    const handler = handlers.get(keyOf(item));
    // Stopping never takes the person to another screen: with no screen recording there is nothing to stop.
    if (item.payload.action === 'stop' || item.payload.action === 'record_stop') { void run(item, handler ?? (async () => { throw failure('RECORDING_NOT_RUNNING'); })); return; }
    open(item.task, item.payload);
    if (handler) { void run(item, handler); return; }
    waiting.push(item);
    setTimeout(() => { waiting = waiting.filter(other => other !== item); }, WAIT_MS);
  });
}

/** This screen answers the task `key` while it is mounted, always with the handler of its last render. */
export function useWindowTask(key: string, handler: Handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const answer: Handler = payload => latest.current(payload);
    handlers.set(key, answer);
    const mine = waiting.filter(item => keyOf(item) === key);
    waiting = waiting.filter(item => keyOf(item) !== key);
    for (const item of mine) void run(item, answer);
    return () => { if (handlers.get(key) === answer) handlers.delete(key); };
  }, [key]);
}
