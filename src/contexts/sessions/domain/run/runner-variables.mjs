/**
 * Facts every project script can read. The CI_* names match Ionic Appflow's predefined variables,
 * so a team script written for Appflow behaves the same here.
 */
export function runnerVariables(intent, sessionId, commitSha) {
  const ref = intent.ref ?? 'working-copy';
  return {
    MR_ENVIRONMENT: intent.stage, MR_PLATFORM: intent.platform, MR_VARIANT: intent.variant ?? '', MR_SESSION_ID: sessionId,
    MR_GIT_SHA: commitSha, MR_GIT_REF: ref,
    CI_PLATFORM: intent.platform, CI_GIT_COMMIT_SHA: commitSha, CI_GIT_REF: ref.replace(/^origin\//, ''),
    CI_GIT_REF_TYPE: 'branch', CI_BUILD_ID: sessionId, CI_AUTOMATED_BUILD: '0',
  };
}
