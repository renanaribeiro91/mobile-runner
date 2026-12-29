// @ts-check
/** The first Xcode whose apps iOS 27 closes at launch when they do not adopt scenes (`UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`, seen in a crash report on 2026-12-29). */
export const SCENES_XCODE = 27;

/** An app that already has scenes of its own. */
export const OWN_SCENES = /\b(?:UIWindowSceneDelegate|configurationForConnecting)\b/;

/** An AppDelegate that builds the window itself, or needs it before the scene gives it one; only reading it is fine, since the scene hands it over. */
export const OWN_WINDOW = /\bUIWindow\s*\(|\bwindow\s*=[^=]|\bwindow!|\bwindow\??\s*\.\s*rootViewController\s*=[^=]/;
