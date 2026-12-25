// @ts-check
export class RunnerError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'RunnerError';
    this.code = code;
    this.details = details;
  }
}
export function requireCondition(condition, code, details) {
  if (!condition) throw new RunnerError(code, details);
}
export function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
