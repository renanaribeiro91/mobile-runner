// @ts-check
export const CREDENTIAL_KEY = /user(name)?|pass(word)?|token|secret|cred|api[_.-]?key|auth/i;
export const VARIABLE_REFERENCE = /\$\{[^}]*\}|\$\w+|%\w+%/g;
