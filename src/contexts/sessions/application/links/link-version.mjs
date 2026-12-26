/** How a version reads on screen: a ref by its name, the working folder by its branch. */
export const versionText = (version, branch) => version.sourceMode === 'ref' ? version.ref : branch && branch !== 'DETACHED' ? `${branch} · local` : 'local';

/** The version a session runs, as a link intent states it. */
export const versionOf = session => session.intent?.sourceMode === 'ref' && session.intent.ref ? { sourceMode: 'ref', ref: session.intent.ref } : { sourceMode: 'local' };

/** The working folder counts as one version whatever branch it is on; a ref is the same version only under the same name. */
export const sameVersion = (a, b) => a.sourceMode === b.sourceMode && (a.sourceMode === 'local' || a.ref === b.ref);
