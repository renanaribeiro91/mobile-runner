import type { Session } from '../../../shared/state/types/session.types';
import type { Observe } from '../constants/session-observe.constants.ts';
import type { ReactNode } from 'react';

export type Props = { session: Session; running: boolean; active: boolean; observe: Observe; onObserve: (tab: Observe) => void; /** The logs. */ children: ReactNode };
