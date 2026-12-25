import type { SessionChoice } from '../hooks/use-session-choice';

export type Deps = { choice: SessionChoice; allowed: boolean; request: object; install: boolean; onOpen?: (id: string) => void; onStarted?: () => void };
