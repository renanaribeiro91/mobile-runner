import { PLATFORM_NAMES } from '../../../../../src/contexts/observation/domain/report/session/session-report.constants.mjs';

export const platformLabels: Record<string, string> = PLATFORM_NAMES;

export const hostIsMac = navigator.userAgent.includes('Macintosh');

export const hostIsWindows = navigator.userAgent.includes('Windows');

/** Host tools that only exist for iPhone builds; they never show outside a Mac. */
export const iosToolIds = new Set(['xcode', 'apple-account', 'cocoapods', 'simctl']);

/** iPhone builds need Xcode, so the choice only exists on a Mac. */
export const platformsForHost = (names: string[]) => names.filter(name => name !== 'ios' || hostIsMac);

/** Platforms a project runs on, as far as this computer can offer them. */
export const hostPlatforms = (platforms: Record<string, unknown>) => platformsForHost(Object.entries(platforms).filter(([, value]) => value).map(([name]) => name));
