import { lazy } from 'react';
import { prefetchSessions } from '../../../features/sessions/list/page/model/session-prefetch';

// Loaded on first use: the guides (with their Markdown renderer) and custom flows are not needed to start a session.
export const HelpCenter = lazy(() => import('../../../features/help/center/components/HelpCenter').then(module => ({ default: module.HelpCenter })));
export const Projects = lazy(() => import('../../../features/projects/list/components/Projects').then(module => ({ default: module.Projects })));
export const Mirror = lazy(() => import('../../../features/mirror/stage/components/Mirror').then(module => ({ default: module.Mirror })));
export const Agents = lazy(() => import('../../../features/agents/overview/components/Agents').then(module => ({ default: module.Agents })));
// Warm the chunks once the first screen is idle, so opening them later does not wait on disk.
const warm = () => { void import('../../../features/projects/list/components/Projects'); prefetchSessions(); void import('../../../features/mirror/stage/components/Mirror'); void import('../../../features/agents/overview/components/Agents'); void import('../../../features/help/center/components/HelpCenter'); };
if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 3000 }); else setTimeout(warm, 1500);
