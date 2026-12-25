
/** The single place that chooses how dependencies are installed: the project's own command, or the manager's frozen-lockfile default. */
export function installCommand({ manager, berry = false, locked = true, command }) {
  if (command) return command;
  if (manager === 'yarn' && berry) return ['yarn', 'install', locked ? '--immutable' : '--no-immutable', '--mode=skip-build'];
  if (manager === 'yarn') return ['yarn', 'install', ...(locked ? ['--frozen-lockfile'] : []), '--ignore-scripts'];
  if (manager === 'pnpm') return ['pnpm', 'install', locked ? '--frozen-lockfile' : '--no-frozen-lockfile', '--ignore-scripts'];
  return ['npm', locked ? 'ci' : 'install', '--ignore-scripts'];
}
