import type { SessionChoice } from '../../choice/hooks/use-session-choice';

export type Deps = { choice: SessionChoice; allowed: boolean; request: object; install: boolean; onOpen?: (id: string) => void; onStarted?: () => void };
