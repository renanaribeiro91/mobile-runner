import { Coins, Gauge, ScrollText, SlidersHorizontal, SquareMousePointer } from 'lucide-react';

export type Observe = 'logs' | 'inspector' | 'environment' | 'performance' | 'usage';
/** What a running session lets the person watch, one place each. */
export const observeTabs: [Observe, string, typeof ScrollText][] = [['logs', 'Logs', ScrollText], ['inspector', 'Inspetor', SquareMousePointer], ['environment', 'Aparelho e rede', SlidersHorizontal], ['performance', 'Desempenho', Gauge]];
/** Only on a session an agent used, and it stays after the session ends. */
export const usageTab: [Observe, string, typeof ScrollText] = ['usage', 'Tokens', Coins];
