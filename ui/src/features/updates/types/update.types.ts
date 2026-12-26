export type UpdateStep = 'download' | 'dependencies' | 'build' | 'ready';

/** `phase` drives the banner; the coordinator maps update.check/prepare/apply and update.progress onto it. */
export type UpdateStatus = {
  phase: 'idle' | 'available' | 'preparing' | 'ready' | 'applying' | 'applied' | 'error';
  current?: string;
  latest?: string;
  notes?: string;
  step?: UpdateStep;
  /** The person pressed Atualizar: once the version is ready it is applied without a second click. */
  wantsApply?: boolean;
  /** Already translated message (PT-BR) for phase 'error'. */
  error?: string;
};
