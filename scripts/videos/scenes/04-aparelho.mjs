import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { requireAndroid } from '../lib/environment/env.mjs';
import { addProject, registerProject } from '../lib/scene/project-flows.mjs';
import { waitForSession, planAndStart, startSession } from '../lib/scene/session-flows.mjs';

export default {
  id: '04', name: 'aparelho', title: 'Rodar no aparelho',
  run: async opts => {
    const devices = await requireAndroid(); // PULADA se não houver adb/dispositivo
    return runScene({ ...opts, id: '04', name: 'aparelho', title: 'Rodar no aparelho' }, async ctx => {
      ctx.report.androidDevices = devices.length;
      await ctx.step('Preparação: cadastrar o projeto público', async page => { await registerProject(ctx); await addProject(page); });
      await ctx.step(L.captions.s4a + ' / ' + L.captions.s4b, page => planAndStart(page, { platform: L.newSession.platformAndroid }));
      await ctx.step(L.captions.s4b, page => startSession(page, { platform: L.newSession.platformAndroid }));
      await ctx.step(L.captions.s4c, page => waitForSession(page, page.getByText(L.sessions.running), 900000));
    });
  },
};
