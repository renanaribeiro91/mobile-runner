// @ts-check

export class ToolError extends Error {
  /** @param {string} code */
  constructor(code) { super(code); this.code = code; }
}
