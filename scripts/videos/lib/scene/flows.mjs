// Fluxos reutilizáveis entre cenas. Só usa role/nome acessível (textos em labels.mjs).
import { labels as L } from './labels.mjs';
import { cloneDemoProject } from '../environment/env.mjs';

export const openNav = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name }).click();

// O app verifica sozinho ao abrir; a cena aguarda esse resultado e refaz a verificação na tela.
export async function checkPrerequisites(page) {
  await openNav(page, L.nav.settings);
  const done = page.getByText(/\d+ de \d+ prontos/);
  await done.waitFor({ timeout: 120000 });
  await page.getByRole('button', { name: L.settings.recheck, exact: true }).click();
  await done.waitFor({ timeout: 120000 });
}

export async function registerProject(ctx) {
  const { page } = ctx;
  const project = await cloneDemoProject(ctx.tmp);
  await openNav(page, L.nav.projects);
  await page.getByText(L.projects.typePath, { exact: true }).click();
  await ctx.maskInput('#checkout');
  const folder = page.getByLabel(L.projects.folder, { exact: true }).first();
  await folder.fill(project);
  return { project, folder };
}

export async function addProject(page) {
  await page.getByRole('button', { name: L.projects.add, exact: true }).click();
  await page.getByRole('tab', { name: L.projects.overview }).waitFor({ timeout: 60000 });
}

// Projeto sem .mobile-runner.json: o Start do navegador vem do pipeline salvo no Runner.
export async function saveWebStart(page) {
  await page.getByRole('tab', { name: L.projects.pipeline, exact: true }).click();
  await page.getByLabel(L.projects.start, { exact: true }).fill(L.projects.startCommand);
  await page.getByRole('button', { name: L.projects.save, exact: true }).click();
  await page.getByRole('button', { name: L.projects.save, exact: true }).waitFor({ state: 'visible' });
}

export async function planAndStart(page, { platform, device, local = false }) {
  await page.reload();
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor();
  await openNav(page, L.nav.newSession);
  await page.getByLabel(L.newSession.project, { exact: true }).selectOption({ index: 1 });
  if (local) await page.getByRole('radio', { name: L.newSession.sourceLocal }).check();
  await page.getByRole('radio', { name: platform }).check();
  if (device) await page.getByLabel(L.newSession.device).selectOption(device);
  const start = page.getByRole('button', { name: L.newSession.start, exact: true });
  await start.waitFor();
  return start;
}

/** Inicia a sessão; se o projeto pede um Node que falta, o Runner instala a versão pedida e a sessão recomeça. O Runner abre Sessões sozinho quando a verificação termina. */
export async function startSession(page) {
  const start = page.getByRole('button', { name: L.newSession.start, exact: true });
  const opened = () => page.getByRole('heading', { name: L.nav.sessions }).waitFor({ timeout: 10000 }).then(() => true, () => false);
  await start.click();
  const install = page.getByRole('button', { name: /^Instalar Node \d+/ });
  // A verificação do Android demora mais que a do navegador: espera até 2 min pelo botão de instalar ou pela tela de Sessões.
  const needsNode = await Promise.race([
    install.waitFor({ timeout: 120000 }).then(() => true, () => false),
    page.getByRole('heading', { name: L.nav.sessions }).waitFor({ timeout: 120000 }).then(() => false, () => false),
  ]);
  if (needsNode) {
    await install.click();
    const cancel = page.getByRole('button', { name: 'Cancelar', exact: true });
    await cancel.waitFor({ timeout: 30000 }).catch(() => {});
    await cancel.waitFor({ state: 'detached', timeout: 600000 });
    await start.click();
  }
  for (let attempt = 0; attempt < 30; attempt++) if (await opened()) return;
  // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
  throw new Error(`O Runner não abriu Sessões depois de iniciar. Tela: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 1500)}`);
}

// Ao iniciar, o Runner já abre Sessões antes de a sessão aparecer na lista; clicar de novo em Sessões recarrega a lista (sair da tela antes da hora interrompe o início).
export async function waitForSession(page, locator, timeout = 600000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await openNav(page, L.nav.sessions);
    if (await locator.first().waitFor({ timeout: 10000 }).then(() => true, () => false)) return;
    const failed = page.getByText('Falhou', { exact: true });
    // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
    if (await failed.count()) throw new Error(`A sessão falhou: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 1200)}`);
  }
  throw new Error('A sessão não apareceu em Sessões');
}
