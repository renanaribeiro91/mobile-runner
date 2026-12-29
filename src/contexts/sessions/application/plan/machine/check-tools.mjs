import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { commitNeeds, folderNeeds } from '../../../../build/application/native-needs.mjs';
import { iosNotices, versionNotice } from '../../../../build/domain/versions/version-cases.mjs';
import { installableMajor } from '../../../../toolchain/infrastructure/java/jdk.mjs';
import { toolSearchDirs } from '../../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { XCODE_PROBLEMS } from '../../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { issue } from '../report/plan-report.mjs';

export const missingTool = (message, installId, label, version) => ({ ...issue('TOOLCHAIN_MISSING', message), action: { kind: 'install-tool', installId, label, ...(version ? { version: String(version) } : {}) } });

/** What this project needs of the computer, from the version chosen: the folder for its working copy, the commit for a branch. */
const needsOf = ({ repository, selection, gitSource, sourceRoot }) => (gitSource.mode === 'local' ? folderNeeds(repository, selection.platform) : commitNeeds(repository, selection.platform, { root: sourceRoot, sha: gitSource.sha }))
  .catch(() => ({}));

/** The shortcuts macOS keeps at /usr/bin/java and /usr/bin/xcodebuild exist without the tool: it is asked, as Prerequisites does. `notes` ask for attention and do not stop the session; `notices` say where versions differ and what the Runner does about it; `app` is the oldest system it runs on. */
export const checkTools = {
  async android(plan) {
    const [java, { java: need, minSdk }] = await Promise.all([plan.toolProbes.java(), needsOf(plan)]);
    const version = need ? installableMajor(need) : null;
    if (!java) return { problem: missingTool('Java não encontrado.', 'jdk', 'Instalar Java', version) };
    if (java.slow) return { app: { minSdk }, notes: [{ code: 'JAVA_SLOW', message: errorMessages.JAVA_SLOW }] };
    const absent = version && plan.toolProbes.jdk && !await plan.toolProbes.jdk(need);
    return { app: { minSdk }, notices: absent ? [versionNotice('JAVA_PROJECT_VERSION', { need: version })] : [] };
  },
  async ios(plan) {
    const [xcode, needs] = await Promise.all([plan.toolProbes.xcode(), needsOf(plan)]);
    if (!xcode.ok) return { problem: issue(XCODE_PROBLEMS[xcode.reason], errorMessages[XCODE_PROBLEMS[xcode.reason]]) };
    const pod = needs.pods === false || await resolveBinary('pod', { extraDirs: toolSearchDirs() }).catch(() => null);
    if (!pod) return { problem: missingTool('CocoaPods não encontrado.', 'cocoapods', 'Instalar CocoaPods') };
    const oldest = needs.minIos ? await plan.toolProbes.oldestIos?.() : null;
    return { teams: needs.teams, app: { minIos: needs.minIos, oldest }, notices: iosNotices(needs, xcode.version) };
  },
};
