import { useEffect, useRef } from 'react';
import { answerTasks } from '../model/window-tasks';
import type { Handler } from '../types/window-tasks.types';

/** This screen answers the task `key` while it is mounted, always with the handler of its last render. */
export function useWindowTask(key: string, handler: Handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => answerTasks(key, payload => latest.current(payload)), [key]);
}
