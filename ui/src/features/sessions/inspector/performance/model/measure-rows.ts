import type { Metrics } from '../types/performance-panel.types';
import { count, memory, ms } from './measure-text';

/** Only what tells whether the page is healthy: memory, DOM size, listeners and the time spent so far in scripts and layout. */
export const measureRows = (now: Metrics): [string, string][] => [
  ['Memória em uso', memory(now.heapUsedBytes)], ['Nós do DOM', count(now.domNodes)], ['Listeners', count(now.eventListeners)],
  ['Tempo em scripts, desde que a página abriu', ms(now.scriptSeconds)], ['Tempo em layout, desde que a página abriu', ms(now.layoutSeconds)],
  ['Carregamento da página', ms(now.loadSeconds)], ['Primeira pintura', ms(now.firstPaintSeconds)], ['Recursos carregados', count(now.resources)], ['Quadros por segundo', count(now.fps)]];
