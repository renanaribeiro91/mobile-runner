/** How many times, and how far apart, the iPhone is asked for the report of an app that just closed: it writes the report a moment after. */
export const REPORT_TRIES = 4;
export const REPORT_WAIT_MS = 2000;
/** UIKit closing an app compiled by Xcode 27 that has no scenes. */
export const NO_SCENES = /NoSceneLifecycleAdoption|UIScene life ?cycle is required/i;
export const NO_SCENES_CAUSE = 'o iOS 27 só abre apps gerados pelo Xcode 27 que adotam cenas (UIScene), e este ainda não adota. No Capacitor, a adoção está no guia oficial de atualização para o 8.5';
