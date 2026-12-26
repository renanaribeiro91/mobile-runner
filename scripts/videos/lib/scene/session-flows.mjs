import { labels as L } from './labels.mjs';
import { openNav } from './flows.mjs';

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
