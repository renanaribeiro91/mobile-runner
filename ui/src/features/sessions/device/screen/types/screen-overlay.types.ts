import type { ScreenGuide, ScreenStatus } from '../../../../live-screen/stream/types/use-live-screen.types';

export type Props = { guide: ScreenGuide | null; status: ScreenStatus; waiting: string; problem: string; onReconnect: () => void };
