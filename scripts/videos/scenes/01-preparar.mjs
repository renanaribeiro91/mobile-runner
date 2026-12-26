import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { checkPrerequisites } from '../lib/scene/project-flows.mjs';
import { openNav } from '../lib/scene/flows.mjs';

export default {
  id: '01', name: 'preparar', title: 'Preparar a máquina',
  run: opts => runScene({ ...opts, id: '01', name: 'preparar', title: 'Preparar a máquina' }, async ctx => {
    await ctx.step(L.captions.s1a, page => openNav(page, L.nav.settings));
    await ctx.step(L.captions.s1b, page => checkPrerequisites(page));
    await ctx.step(L.captions.s1c, async page => {
      // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
      ctx.report.result = await page.getByText(/\d+ de \d+ prontos/).innerText();
    });
  }),
};
