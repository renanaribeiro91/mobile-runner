import type { ScreenGuide } from '../../../live-screen/stream/types/use-live-screen.types';
import type { Phone, SavedPhone } from './phone.types';

/** What in this computer keeps the phones away: no local network, or something blocking it. */
export type ComputerProblem = 'offline' | 'blocked';
export type Found = { limit: number; phones: Phone[]; saved: SavedPhone[]; computer?: ComputerProblem; guide?: ScreenGuide };
