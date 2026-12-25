import { Gauge, ScrollText, SlidersHorizontal, SquareMousePointer } from 'lucide-react';

export type Observe = 'logs' | 'inspector' | 'environment' | 'performance';
/** What a running session lets the person watch, one place each. */
export const observeTabs: [Observe, string, typeof ScrollText][] = [['logs', 'Logs', ScrollText], ['inspector', 'Inspetor', SquareMousePointer], ['environment', 'Aparelho e rede', SlidersHorizontal], ['performance', 'Desempenho', Gauge]];
