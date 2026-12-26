import type { ScreenStatus } from '../../../../live-screen/stream/types/use-live-screen.types';

export type Props = { status: ScreenStatus; waiting: string; problem: string; onReconnect: () => void };
