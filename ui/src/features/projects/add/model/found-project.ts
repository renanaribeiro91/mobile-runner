import { platformLabels, platformsForHost } from '../../../../shared/platforms/model/platform-labels';
import { errorOf, messageFor } from '../../../../shared/runner/model/runner-error';
import { noCommitFolder } from '../constants/add-project.constants.ts';
import type { FoundApp } from '../types/add-project.types';

export const runsOn = (app: FoundApp) => platformsForHost(Object.entries(app.capabilities).filter(([, status]) => status === 'STRUCTURE_VERIFIED').map(([name]) => name)).map(name => platformLabels[name] ?? name);

// The version-list message of this code is about refreshing refs, which a folder with no commit never reaches.
export const failureOf = (error: unknown) => { const { code, reason } = errorOf(error); return reason ?? (code === 'GIT_REFERENCE_UNAVAILABLE' ? noCommitFolder : messageFor(code)); };
