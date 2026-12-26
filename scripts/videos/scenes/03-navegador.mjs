import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { addProject, saveWebStart, registerProject } from '../lib/scene/project-flows.mjs';
import { waitForSession, planAndStart, startSession } from '../lib/scene/session-flows.mjs';

/** Registra o projeto e inicia a sessão Web. Compartilhado com a cena 6. */
export async function startWebSession(ctx) {
  const c = L.captions;
  await ctx.step('Preparação: cadastrar o projeto público', async page => { await registerProject(ctx); await addProject(page); await saveWebStart(page); });
  await ctx.step(c.s3a + ' / ' + c.s3b, async page => {
    await planAndStart(page, { platform: L.newSession.platformWeb });
  });
  await ctx.step(c.s3c, page => startSession(page, { platform: L.newSession.platformWeb }));
  await ctx.step(c.s3e, async page => {
    await waitForSession(page, page.getByRole('link', { name: L.sessions.openBrowser, exact: true }));
  });
}

export default {
  id: '03', name: 'navegador', title: 'Rodar no navegador',
  run: opts => runScene({ ...opts, id: '03', name: 'navegador', title: 'Rodar no navegador' }, async ctx => {
    await startWebSession(ctx);
    // Abrir no navegador chama o navegador do sistema (fora da gravação): verifica o endereço de verdade por HTTP.
    const href = await ctx.page.getByRole('link', { name: L.sessions.openBrowser, exact: true }).first().getAttribute('href');
    const response = await fetch(href);
    ctx.report.checks.push({ where: 'GET do link "Abrir no navegador"', status: response.status });
    if (!response.ok) throw new Error(`Página da sessão respondeu ${response.status}`);
  }),
};
