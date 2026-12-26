import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const iosWords = /iPhone|simulador|Simulator|Xcode|CocoaPods/i;
const agents = { linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36' };

async function openAs(system) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-matrix-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.resolve('tests/ui/support/core/matrix-core.mjs') } });
  await app.context().addInitScript(userAgent => Object.defineProperty(navigator, 'userAgent', { get: () => userAgent }), agents[system]);
  const page = await app.firstWindow();
  await page.waitForURL(/^runner:/);
  await page.reload();
  const screen = page.locator('.page:not([hidden])');
  const go = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  return { app, dataDir, page, screen, go };
}

async function expectNoIos(screen, visible) {
  if (visible) await expect(screen).toContainText(iosWords); else await expect(screen).not.toContainText(iosWords);
}

async function walk({ page, screen, go }, visible) {
  await go('Nova sessão');
  await page.locator('#new-session-repository').selectOption('app');
  await expect(screen.getByRole('radio', { name: 'Android' })).toBeVisible();
  await expect(screen.getByRole('radio', { name: 'iPhone' })).toHaveCount(visible ? 1 : 0);
  await go('Ajustes');
  await expect(screen.getByText('Git', { exact: true })).toBeVisible();
  if (visible) await expect(screen).toContainText(iosWords); else await expect(screen).not.toContainText(iosWords);
  await go('Projetos');
  await page.getByRole('button', { name: 'Abrir app' }).click();
  await expect(screen.getByText('Android', { exact: true }).first()).toBeVisible();
  await expect(screen.locator('dl.facts')).toContainText('Android');
  if (visible) await expect(screen.locator('dl.facts')).toContainText('iPhone'); else await expect(screen.locator('dl.facts')).not.toContainText('iPhone');
  await expect(page.locator('#project-requirements-title')).not.toContainText('Verificando…');
  await expectNoIos(screen, visible);
  await page.getByRole('tab', { name: 'Configuração' }).click();
  const config = page.getByRole('tabpanel', { name: 'Configuração' });
  await expect(config.getByLabel('Arquivo .mobile-runner.json')).toBeVisible();
  await expect(config.locator('thead th')).toHaveCount(0);
  await expect(config.getByText('API_URL').first()).toBeVisible();
  await go('Ajuda');
  await page.getByRole('button', { name: 'Primeiros passos' }).first().click();
  await expectNoIos(screen, visible);
  await expect(page.getByRole('button', { name: 'Executar no Android' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Executar no iPhone e simulador' })).toHaveCount(visible ? 1 : 0);
}

for (const [system, visible] of [['linux', false], ['mac', true]]) {
  test(`${system}: ${visible ? 'iPhone, Simulator, Xcode e CocoaPods aparecem' : 'nenhuma tela mostra iPhone, Simulator, Xcode ou CocoaPods'}`, async () => {
    const session = await openAs(system);
    try { await walk(session, visible); } finally { await session.app.close(); await rm(session.dataDir, { recursive: true, force: true }); }
  });
}
