import { _electron as electron } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { androidSdkPath } from '../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { guardScript } from '../privacy/page-guard.mjs';
import { findSensitive } from '../privacy/privacy.mjs';
import { makeTemp, Skip } from '../environment/env.mjs';
import { PAUSE_MS } from './scene.constants.mjs';

// HOME da cena é descartável; o Android SDK e os AVDs reais são apontados explicitamente.
const realSdk = androidSdkPath();
const realAvdHome = process.env.ANDROID_AVD_HOME ?? path.join(os.homedir(), '.android/avd');
const repoRoot = path.resolve(import.meta.dirname, '../../../..');

/** Executa uma cena gravando o app real. `body(ctx)` usa ctx.step(legenda, fn). */
export async function runScene({ id, name, title, outDir, captions = true }, body) {
  const base = `${id}-${name}`;
  await mkdir(outDir, { recursive: true });
  const tmp = await makeTemp(base);
  const home = path.join(tmp, 'home'); const data = path.join(tmp, 'data'); const rawVideo = path.join(tmp, 'video');
  await Promise.all([mkdir(home), mkdir(data), mkdir(rawVideo)]);
  const literals = [os.homedir(), tmp, repoRoot].filter(l => l.length > 4);
  const report = { scene: base, title, startedAt: new Date().toISOString(), steps: [], checks: [], status: 'FAILED' };
  const started = Date.now();
  let app; let page; let error;
  const ctx = { tmp, home, data, report, get page() { return page; }, get app() { return app; } };
  const scan = async where => {
    await page.evaluate(() => window.__videoSweep?.());
    const leaks = await page.evaluate(() => window.__videoScan?.() ?? ['guarda ausente']);
    // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
    const text = await page.evaluate(() => document.body.innerText);
    report.checks.push({ where, unmaskedLeaks: leaks.length, visibleSensitiveInText: findSensitive(text, literals).length });
    if (leaks.length) throw new Error(`Privacidade: conteúdo sensível visível em "${where}": ${leaks.join(' | ')}`);
  };
  ctx.step = async (caption, fn) => {
    const t0 = Date.now();
    await page.evaluate(text => window.__videoCaption?.(text), captions ? caption : '');
    await scan(`antes: ${caption}`);
    await fn(page);
    await scan(`depois: ${caption}`);
    await page.waitForTimeout(PAUSE_MS);
    report.steps.push({ caption, ms: Date.now() - t0 });
  };
  ctx.maskInput = async selector => page.evaluate(sel => window.__videoMaskInput(sel), selector);
  try {
    app = await electron.launch({
      args: ['.'], cwd: repoRoot, colorScheme: 'light',
      env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE')), MR_DATA_DIR: data, HOME: home, ANDROID_HOME: realSdk, ANDROID_SDK_ROOT: realSdk, ANDROID_AVD_HOME: realAvdHome },
      recordVideo: { dir: rawVideo, size: { width: 1280, height: 800 } },
    });
    page = await app.firstWindow();
    await page.addInitScript(guardScript(literals));
    // 1280x800 de conteúdo (sem a barra de título), igual ao tamanho do vídeo.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800));
    await page.reload(); // aplica o script de guarda antes de qualquer conteúdo gravado
    await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor();
    await page.waitForTimeout(PAUSE_MS);
    await body(ctx);
    report.status = 'OK';
  } catch (caught) {
    error = caught;
    if (caught instanceof Skip) { report.status = 'SKIPPED'; report.reason = caught.message; } else report.error = String(caught.stack ?? caught);
  } finally {
    const video = page?.video();
    await app?.close().catch(() => {});
    report.durationSec = Math.round((Date.now() - started) / 100) / 10;
    report.finishedAt = new Date().toISOString();
    if (video && report.status !== 'SKIPPED') {
      const target = path.join(outDir, `${base}.webm`);
      try { await video.saveAs(target); report.video = path.basename(target); } catch (e) { report.videoError = String(e.message); }
    }
    if (report.status !== 'SKIPPED') await writeFile(path.join(outDir, `${base}.json`), JSON.stringify(report, null, 2));
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
  if (error instanceof Skip) { console.log(`PULADA: ${error.message}`); return report; }
  if (error) throw error;
  return report;
}
