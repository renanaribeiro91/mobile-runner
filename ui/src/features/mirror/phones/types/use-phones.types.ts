import type { ScreenGuide } from '../../../live-screen/stream/types/use-live-screen.types';
import type { Phone } from './phone.types';

export type Found = { limit: number; phones: Phone[]; guide?: ScreenGuide };
