// @ts-check

/** The `version` a project's package.json declares, when it says something: absent, not text, not a version number and Angular's placeholder 0.0.0 say nothing. @param {string | null | undefined} packageText */
export function appVersionOf(packageText) {
  try {
    const { version } = JSON.parse(packageText ?? '');
    return typeof version === 'string' && /^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(version) && !/^0\.0\.0(?![.\d])/.test(version) ? version : undefined;
  } catch { return undefined; }
}

/**
 * How the code of a session or install reads everywhere (screens and MCP): `develop · v1.4.2`, and `develop · local · v1.4.2` for the working folder.
 * @param {{ ref?: string, local?: boolean, version?: string }} parts
 */
export const codeLabel = ({ ref, local, version }) => [ref, local ? 'local' : '', version ? `v${version}` : ''].filter(Boolean).join(' · ');

/**
 * Where a session's code comes from, as every screen and the MCP say it: the branch (the folder's own for Live Reload), its version and the short commit.
 * A session with no branch to name says nothing.
 * @param {{ sourceMode?: string, ref?: string, commit?: { branch?: string }, appVersion?: string, commitSha?: string }} session
 */
export function sessionCode(session) {
  const local = session.sourceMode !== 'ref';
  const ref = local ? session.commit?.branch : session.ref;
  return ref ? [codeLabel({ ref, local, version: session.appVersion }), session.commitSha?.slice(0, 7)].filter(Boolean).join(' · ') : '';
}

/**
 * The line that says what a run is starting, in the MCP answer and in the Logs: mode (with the branch it tests), project, variant and where it opens.
 * Where it opens is the device's name, or what the Runner picks for that platform.
 * @param {{ ref?: string, project?: string, variant?: string, platform?: string, device?: string }} parts
 */
export const startLine = ({ ref, project, variant, platform, device }) => [ref ? `Testar branch ${ref}` : 'Desenvolver (Live Reload)', project, variant,
  device ?? (platform === 'ios' ? 'iPhone ou Simulador escolhido pelo Runner' : platform === 'android' ? 'aparelho Android escolhido pelo Runner' : 'navegador')].filter(Boolean).join(' · ');

/** What every list, detail and the MCP call a run: the same names the Nova sessão shows for each way of starting one. */
export const kindLabels = Object.freeze({ dev: 'Desenvolver', branch: 'Testar uma branch', install: 'Instalação' });

/**
 * What an item of the Sessões list is, from what its record says: an install records where its app came from; a session records whether it ran the local code (Live Reload) or a branch or tag.
 * A session with no mode recorded yet was started on the local code, as the engine reads it.
 * @param {{ source?: { kind?: string }, intent?: { sourceMode?: string }, sourceMode?: string }} item
 */
export const kindLabel = item => item.source?.kind ? kindLabels.install : (item.intent?.sourceMode ?? item.sourceMode) === 'ref' ? kindLabels.branch : kindLabels.dev;

/**
 * The code of a session as the screens show it, one field each: the version (`v1.4.2`) and the branch with the short commit (`develop · a1b2c3d`). A field with nothing to say is empty.
 * @param {{ sourceMode?: string, ref?: string, commit?: { branch?: string }, appVersion?: string, commitSha?: string }} session
 */
export const sessionCodeParts = session => ({
  version: session.appVersion ? `v${session.appVersion}` : '',
  code: [session.sourceMode !== 'ref' ? session.commit?.branch : session.ref, session.commitSha?.slice(0, 7)].filter(Boolean).join(' · '),
});

/**
 * The same two fields for an install: a Branch reads like a session; a file has no branch, only the version its package declares.
 * @param {{ source: Record<string, any> }} operation
 */
export const installCodeParts = ({ source }) => ({
  version: source.version ? `v${source.version}` : '',
  code: source.kind === 'branch' ? [source.ref, source.commit?.slice(0, 7)].filter(Boolean).join(' · ') : '',
});
