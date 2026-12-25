// @ts-check
export const PLUGIN = 'runner-copiloto';
export const MARKETPLACE = 'mobile-runner';
export const ID = `${PLUGIN}@${MARKETPLACE}`;
export const KEEP = 'work';
export const SKIP = new Set(['evals', '.DS_Store']);
export const ALREADY_GONE = /not (found|installed)|no marketplace|unknown (plugin|marketplace)|does not exist|não (encontrad|instalad)/i;
