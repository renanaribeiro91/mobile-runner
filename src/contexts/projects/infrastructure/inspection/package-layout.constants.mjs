export const MAX_PACKAGES = 32;
export const LOCKFILES = { 'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun' };
export const PACKAGE_MANAGER = /^(npm|pnpm|yarn|bun)@\d+(?:\.\d+){0,2}(?:[-+][A-Za-z0-9.-]+)?$/;
