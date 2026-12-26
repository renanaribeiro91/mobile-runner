import type { Stage } from '../../stage/hooks/use-stage';
import type { usePhones } from '../../phones/hooks/use-phones';

export type Options = { stage: Stage; read: ReturnType<typeof usePhones>['read']; setNotice: (text: string) => void };
