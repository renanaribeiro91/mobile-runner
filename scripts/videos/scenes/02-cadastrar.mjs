import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { addProject, registerProject } from '../lib/scene/project-flows.mjs';
import { openNav } from '../lib/scene/flows.mjs';

export default {
  id: '02', name: 'cadastrar', title: 'Cadastrar projeto',
  run: opts => runScene({ ...opts, id: '02', name: 'cadastrar', title: 'Cadastrar projeto' }, async ctx => {
    await ctx.step(L.captions.s2a, page => openNav(page, L.nav.projects));
    await ctx.step(L.captions.s2b, async () => { await registerProject(ctx); });
    await ctx.step(L.captions.s2c, page => addProject(page));
    await ctx.step(L.captions.s2d, async page => {
      await page.getByRole('tab', { name: L.projects.pipeline, exact: true }).click();
      await page.getByLabel(L.projects.start, { exact: true }).fill(L.projects.startCommand);
      await page.getByRole('button', { name: L.projects.more, exact: true }).click();
      await page.getByRole('menuitem', { name: L.projects.share, exact: true }).click();
      await page.getByLabel(L.projects.draftRegion).waitFor({ timeout: 60000 });
    });
  }),
};
