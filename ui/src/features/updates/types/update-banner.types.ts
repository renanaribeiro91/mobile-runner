import type { UpdateStatus } from './update.types';

export type Props = { status: UpdateStatus; onPrepare: () => void; onApply: () => void; onDismiss: () => void };
