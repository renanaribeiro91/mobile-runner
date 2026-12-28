import type { Session } from '../../../shared/state/types/session.types';
import type { Observe } from '../constants/session-observe.constants.ts';
import type { Usage } from '../../../usage/types/usage.types';
import type { ReactNode } from 'react';

export type Props = { session: Session; running: boolean; active: boolean; observe: Observe; onObserve: (tab: Observe) => void; /** What agents spent on it; null when none used it. */ usage: Usage | null; /** The logs. */ children: ReactNode };
