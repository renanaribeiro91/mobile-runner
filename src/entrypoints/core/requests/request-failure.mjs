import { contractProblemText } from '../../../contexts/projects/domain/contract/contract-problems.mjs';

export const codeOf = (error, fallback) => /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : fallback;

/** What of a failure leaves the core: its code and the words written for the person, never a stack or a path. */
export function failureOf(error) {
  const code = codeOf(error, 'RUNNER_IO_FAILURE');
  const prerequisites = Array.isArray(error.details?.prerequisites) ? error.details.prerequisites.map(item => item.code).filter(value => /^[A-Z][A-Z0-9_]{2,79}$/.test(value)) : [];
  return { code, ...(typeof error.details?.reason === 'string' ? { reason: error.details.reason.slice(0, 300) } : {}), ...(typeof error.details?.cause === 'string' ? { cause: error.details.cause.slice(0, 300) } : {}), ...(prerequisites.length ? { prerequisites } : {}), ...(code === 'PROJECT_CONTRACT_INVALID' && error.details?.problem ? { problem: contractProblemText(error.details) } : {}) };
}
