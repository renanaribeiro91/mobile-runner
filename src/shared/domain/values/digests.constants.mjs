// @ts-check
/** A git commit id, SHA-1 or SHA-256, in full. */
export const COMMIT_SHA = /^[a-f0-9]{40,64}$/;
/** A SHA-256 digest: of a plan, of a dependency set, of a file. */
export const DIGEST = /^[a-f0-9]{64}$/;
