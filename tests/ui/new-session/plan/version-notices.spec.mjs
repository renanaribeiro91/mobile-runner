import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { versionNotice } from '../../../../src/contexts/build/domain/versions/version-cases.mjs';
import { VERSION_GUIDES } from '../../../../src/contexts/build/domain/versions/version-cases.constants.mjs';

const adapted = versionNotice('IOS_SCENES_ADOPTED'), old = versionNotice('DEVICE_SYSTEM_OLD', { need: 'iOS 15.0', have: 'iOS 14.8', device: 'iPhone de teste' });
const names = Array.from({ length: 20 }, (_, index) => `Loja ${index + 1}`);
const projects = { summary: '20 projetos ainda não estão prontos para o iOS 27', guide: VERSION_GUIDES.scenes, groups: [{ text: 'O Runner adapta a cópia de cada sessão; não precisa fazer nada para rodar.', names }] };

async function open(notices) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-versions-')));
  const answers = {
    'doctor.run': { prerequisites: [{ id: 'xcode', status: 'ok', message: 'Xcode 27.3 disponível.', ...(notices.length ? { projects } : {}) }, { id: 'git', status: 'ok', message: 'Git encontrado.' }] },
    'doctor.updates': { updates: [] }, 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'session.list': [], 'devices.list': [],
    'catalog.list': [{ id: 'loja', checkoutPath: '/work/loja', defaultBranch: 'main', manifest: { displayName: 'Loja', stages: { dev: {} }, platforms: { ios: {} }, variants: [] } }],
    'git.branches': { current: { name: 'main', subject: 'ajusta', committedAt: '2026-12-29T10:00:00Z', unpushed: false, dirty: false }, branches: [], tags: [] },
    'contract.read': { repositoryId: 'loja', file: '.mobile-runner.json', version: { branch: 'main', sha: 'a' }, folderBranch: 'main', editable: true, present: true, scripts: [],
      contract: { schemaVersion: 3, environments: { dev: { name: 'Dev', ios: { scripts: ['start'] } } } }, availability: { '': { dev: { ios: { available: true } } } } },
    'session.plan': { status: 'READY', planDigest: 'a'.repeat(64), commitSha: 'b'.repeat(40), items: [{ id: 'platform', status: 'ok', message: 'Instala e abre em iPhone.', ...(notices.length ? { notices } : {}) }] },
  };
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `const answers = ${JSON.stringify(answers)};
  process.parentPort.on('message', ({ data: { id, channel } }) => process.parentPort.postMessage(Object.hasOwn(answers, channel) ? { id, ok: true, result: answers[channel] } : { id, ok: false, error: { code: 'COMMAND_INVALID' } }));`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  return { app, page: await app.firstWindow(), close: async () => { await app.close(); await rm(directory, { recursive: true, force: true }); } };
}
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('projeto que ainda não está pronto: o aviso aparece no projeto com o guia, sem virar pendência, e em Ajustes é uma linha com os nomes para quem abre', async () => {
  const { app, page, close } = await open([adapted, old]);
  try {
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir Loja' }).click();
    const checks = page.locator('.requirements');
    await expect(checks.locator('#project-requirements-title')).toHaveText('Pronto para rodar, com um aviso');
    await expect(checks.getByText(adapted.message)).toBeVisible();
    await expect(checks.getByRole('status').first()).toContainText(old.message);
    await expect(checks.getByRole('link', { name: 'Como resolver no projeto' })).toHaveAttribute('href', VERSION_GUIDES.scenes);
    await shot(page, 'projeto');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 720));
    await shot(page, 'projeto-estreito');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const xcode = page.locator('.checks > li').filter({ hasText: 'Xcode' });
    await expect(xcode).toHaveAttribute('data-status', 'ok');
    await expect(xcode.getByText('Loja 7', { exact: false })).toBeHidden();
    await shot(page, 'ajustes');
    await xcode.getByText(projects.summary).click();
    await expect(xcode.getByText('Loja 7', { exact: false })).toBeVisible();
    await shot(page, 'ajustes-aberto');
  } finally { await close(); }
});

test('Nova sessão mostra o aviso antes de iniciar e a sessão continua podendo começar; sem nada a dizer, nada aparece', async () => {
  for (const notices of [[adapted], []]) {
    const { page, close } = await open(notices);
    try {
      const section = page.getByRole('region', { name: 'Nova sessão' });
      await section.getByLabel('Projeto', { exact: true }).selectOption('loja');
      await expect(section.locator('.start-bar button')).toBeEnabled();
      await expect(section.getByText(adapted.message)).toHaveCount(notices.length);
      await expect(section.getByRole('link', { name: 'Como resolver no projeto' })).toHaveCount(notices.length);
      await shot(page, `nova-sessao-${notices.length}`);
    } finally { await close(); }
  }
});
