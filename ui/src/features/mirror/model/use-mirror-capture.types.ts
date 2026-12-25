import type { Stage } from '../hooks/use-stage';
import type { usePhones } from '../hooks/use-phones';

export type Options = { stage: Stage; read: ReturnType<typeof usePhones>['read']; setNotice: (text: string) => void };
