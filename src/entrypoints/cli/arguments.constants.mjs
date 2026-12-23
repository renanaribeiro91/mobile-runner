/** The options that take a value. */
export const TEXT_OPTIONS = ['host', 'variant', 'stage', 'platform', 'session', 'channel', 'severity', 'source', 'ref', 'match', 'limit', 'device', 'android-user', 'install', 'path', 'repo', 'branch', 'app', 'plan-digest', 'max-age-days', 'groups'];

/** The commands written in two words: `repos list`. */
export const GROUPED = ['repos', 'session', 'projects', 'cache', 'config'];

export const COMMANDS = ['doctor', 'mcp', 'logs', 'branches', 'repos.list', 'repos.add', 'repos.remove', 'repos.working-copy', 'repos.contract', 'projects.inspect', 'projects.draft', 'session.list', 'session.stop', 'session.plan', 'session.start', 'cache.prune', 'config.export', 'config.import'];

/** What each command accepts; one that is not here accepts any option. */
export const COMMAND_OPTIONS = {
  'repos.list': ['json'],
  'repos.add': ['json', 'path', 'app'],
  'repos.remove': ['json', 'repo'],
  'repos.working-copy': ['json', 'repo', 'branch'],
  'repos.contract': ['json', 'repo', 'source', 'ref'],
  'session.list': ['json'],
  'session.stop': ['json', 'session'],
  'session.plan': ['json', 'repo', 'ref', 'stage', 'platform', 'variant', 'source', 'device', 'android-user', 'link'],
  'session.start': ['json', 'share', 'repo', 'ref', 'stage', 'platform', 'variant', 'source', 'device', 'android-user', 'link', 'plan-digest', 'dry-run'],
  'cache.prune': ['json', 'groups', 'max-age-days', 'dry-run'],
  'config.export': ['json', 'path'],
  'config.import': ['json', 'path', 'checkout', 'yes'],
  'projects.inspect': ['json', 'path', 'branch'],
  'projects.draft': ['json', 'path'],
};

/** The options of a single command. */
export const ONLY_FOR = { follow: 'logs', checkout: 'config.import', groups: 'cache.prune', 'max-age-days': 'cache.prune' };
