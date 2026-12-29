import path from 'node:path';
import { nativeBuildKey } from '../../../../../build/infrastructure/artifacts/build-cache.mjs';
import { nativeInputsDigest, xcodeToolchain } from '../../../../../build/infrastructure/artifacts/native-inputs.mjs';
import { createXcodeFit } from '../../../../../build/infrastructure/native/xcode/fit-to-xcode.mjs';
import { androidToolchain } from '../../../../../build/infrastructure/native/projects/java-requirement.mjs';
import { bringNativeProject } from '../../../../../build/infrastructure/native/branch/local-files.mjs';
import { embedObserver } from '../../../../../build/infrastructure/native/branch/branch-observer.mjs';
import { isPhysicalIos } from '../../../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { buildSigningTeam } from '../../../../../devices/infrastructure/ios/device/signing/signing-team.mjs';
import { getSettings } from '../../../../../settings/infrastructure/preferences/settings.mjs';
import { pointAppAtDevServer } from '../../../../../source/infrastructure/live-sync/live-reload.mjs';
import { installMissingJdk } from '../../../../../toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { expandedSteps } from '../../web/dev-server.mjs';

/** The Android or iPhone app of a session: compiled once per native project and address, reused after that. */
export function createNativeAppBuild({ artifactCollector, buildCache, nativeBuilder, persist, phase, root, runnerNote }) {
  // Equality of the native compile is proven from the native project, not from the code's version, only for Live Reload: a packaged app also carries the web bundle.
  function trackInputs({ entry, intent, signal, context: { workspace, env: profileEnv, repository }, runProfile, liveTarget }) {
    const inputs = {};
    const tell = (...note) => runnerNote(entry, ...note);
    entry.fitToXcode = intent.platform === 'ios' ? createXcodeFit({ work: workspace, tell }) : undefined;
    // Before the first reading: the person's native folder and what the copy gets for Xcode are part of what is compiled, and an app compiled without them is not reused.
    const ready = (async () => {
      await bringNativeProject({ work: workspace, platform: intent.platform, localSource: repository?.checkoutPath, tell })
        .catch(error => tell('warn', 'NATIVE_PROJECT_PARTIAL', `Parte do projeto nativo da sua pasta não foi copiada para a sessão (${error?.code ?? 'erro de leitura'}). O build segue com o que a versão tem.`));
      await entry.fitToXcode?.();
    })();
    ready.catch(() => {});
    entry.nativeInputsFor = live => inputs[live] ??= ready.then(() => nativeInputsDigest({ work: workspace, platform: intent.platform, live, version: entry.state.planDigest, versioned: entry.versionedFiles,
      steps: runProfile ?? null, env: profileEnv, volatileEnv: ['MR_SESSION_ID', 'CI_BUILD_ID', 'MR_GIT_SHA', 'CI_GIT_COMMIT_SHA', 'MR_GIT_REF', 'CI_GIT_REF'],
      extra: { stage: intent.stage, variant: intent.variant ?? '', flavors: repository?.manifest?.platforms?.android?.flavorByStage ?? {}, physical: isPhysicalIos(liveTarget?.id ?? intent.device) },
      toolchain: intent.platform === 'ios' ? xcodeToolchain : () => androidToolchain(workspace, profileEnv, { install: async major => {
        await phase(entry, 'PHASE_JDK_INSTALL', `Instalando o Java ${major} que o projeto pede. Os outros projetos continuam com o deles.`);
        return installMissingJdk(major, { signal });
      } }) }));
  }

  /** Compiles the project's copy and keeps the file it produced, with where it came from. */
  async function compile(job, live, since) {
    const { entry, intent, context, context: { workspace, node, env: profileEnv }, runProfile, observed, buildSignal } = job;
    const built = await nativeBuilder({ sessionRoot: entry.root, sessionId: entry.id, work: workspace, platform: intent.platform, stage: intent.stage,
      flavorByStage: context.repository?.manifest?.platforms?.android?.flavorByStage ?? {},
      profile: runProfile && { ...runProfile, steps: expandedSteps(runProfile, profileEnv) }, nodePath: node.nodePath, npmCliPath: node.npmCliPath, env: profileEnv, signal: buildSignal, fitToXcode: entry.fitToXcode,
      physicalDevice: isPhysicalIos(job.liveTarget?.id ?? intent.device), signingTeam: async () => buildSigningTeam((await getSettings(root)).iosSigningTeam ?? undefined), localSource: context.repository?.checkoutPath,
      ...(live || observed ? { beforeCompile: async () => {
        await (live ? pointAppAtDevServer({ work: workspace, platform: intent.platform, url: live.url }) : embedObserver({ work: workspace, platform: intent.platform, url: observed.url }));
        await phase(entry, 'PHASE_APP_OBSERVE', 'Console, rede e inspetor ligados só nesta sessão (o seu projeto não muda).').catch(() => {});
      } } : {}) });
    buildSignal.throwIfAborted();
    // Automatic toolchain repairs are part of the session proof (code, step and action only).
    if (built?.repairs?.length) { entry.state = { ...entry.state, nativeRepairs: built.repairs }; await persist(entry); }
    await phase(entry, 'PHASE_ARTIFACT', 'Guardando o app gerado.');
    return artifactCollector({ root, sessionId: entry.id, work: workspace, platform: intent.platform, since,
      prefer: intent.platform === 'android' ? '.apk' : '.app', variant: built?.variant,
      provenance: { repositoryId: intent.repositoryId, commitSha: entry.state.commitSha, planDigest: entry.state.planDigest, stage: intent.stage, variant: intent.variant } });
  }

  /** The app for the address the device reaches the Mac at, as the record of its file. */
  async function buildApp(job, live) {
    const { entry, intent, observed, signal, buildAbort, buildSignal } = job;
    const since = Date.now();
    const inputs = await entry.nativeInputsFor(Boolean(live));
    const keyOf = () => nativeBuildKey({ inputs: inputs.digest, liveAddress: live?.address ?? observed?.address });
    const buildKey = keyOf();
    const scope = [intent.repositoryId, intent.platform, intent.stage, intent.variant ?? ''].join('|');
    const liveToken = live?.token ?? observed?.token;
    // Two sessions that want the same binary compile it once: the second waits, then finds it recorded.
    const building = buildCache.exclusive(buildKey, buildSignal, async () => {
      // The one that compiled first may have installed the parts of the SDK this app needs: its app is recorded under the toolchain of now.
      Object.assign(inputs, await inputs.afterBuild());
      // The server.url compiled into the app carries the session token: a recorded build with another token would open a dead address.
      const reused = await buildCache.find(keyOf(), { liveToken });
      if (reused) {
        await phase(entry, 'PHASE_BUILD_REUSED', inputs.byNative ? `App nativo igual ao da sessão anterior: reaproveitado (${path.basename(reused.receipt.file)}).`
          : `Reaproveitando ${path.basename(reused.receipt.file)} (mesma versão do código, variáveis e passos da última vez).`);
        return reused.receipt;
      }
      const changed = inputs.byNative && await buildCache.hasScope(scope);
      await phase(entry, 'PHASE_BUILD', `Gerando o app ${intent.platform === 'ios' ? 'do iPhone' : 'do Android'}${intent.variant ? ` (${intent.variant})` : ''}${changed ? ' de novo: algo que entra nele mudou desde o último, como o código nativo, as variáveis, o endereço, as ferramentas ou a versão do Runner.' : '. A primeira vez demora mais, porque baixa as dependências.'}`);
      const collected = await compile(job, live, since);
      Object.assign(inputs, await inputs.afterBuild());
      await buildCache.save(keyOf(), collected, liveToken, scope);
      return collected;
    });
    // A build stopped because the server could not start says why the server could not, not that it was stopped.
    return building.catch(async error => { if (buildAbort.signal.aborted && !signal.aborted) await live.serving; throw error; });
  }

  return { trackInputs, buildApp };
}
