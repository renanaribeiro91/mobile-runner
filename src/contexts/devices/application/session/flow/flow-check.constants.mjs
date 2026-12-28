// @ts-check
/** Why a set of steps stops when the app did not do what was expected. Any other reason says nothing about the app. */
export const APP_FAILURES = new Set(['NOT_FOUND', 'EXPECT_NOT_MET', 'TIMEOUT', 'DIALOG_OPEN', 'OTHER_ENDING']);
