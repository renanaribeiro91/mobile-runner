import type { VersionNotice } from '../types/version-notices.types';

/** What differs in version and what the Runner does about it, with where the project solves it. With nothing to say it takes no space. */
export function VersionNotices({ notices }: { notices: VersionNotice[] }) {
  return notices.map(({ code, severity, message, guide }) => <p key={code} role="status" className={severity === 'warn' ? 'notice' : 'hint'} data-tone={severity === 'warn' ? 'warn' : undefined}>
    {message}{guide && <> <a href={guide} target="_blank" rel="noreferrer">Como resolver no projeto</a></>}</p>);
}
