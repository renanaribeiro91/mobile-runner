import { createContext } from 'react';

export const PollHealthContext = createContext<((key: string, stalled: boolean) => void) | null>(null);
/** One notice per screen: polls inside it report to it instead of showing their own. */
