import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { adbBinary, requireAndroid } from '../lib/environment/env.mjs';
import { addProject, registerProject } from '../lib/scene/project-flows.mjs';
import { waitForSession, planAndStart, startSession } from '../lib/scene/session-flows.mjs';
import { exec } from '../../../src/shared/process/execution/child/child.mjs';

const screenHash = async serial => createHash('sha1').update((await exec(await adbBinary(), ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 3e7 })).stdout).digest('hex');

export default {
  id: '05', name: 'livereload', title: 'Live Reload',
  run: async opts => {
    const [serial] = await requireAndroid();
    return runScene({ ...opts, id: '05', name: 'livereload', title: 'Live Reload' }, async ctx => {
      let project;
      await ctx.step('Preparação: cadastrar o projeto público', async page => { ({ project } = await registerProject(ctx)); await addProject(page); });
      await ctx.step(L.captions.s5a, page => planAndStart(page, { platform: L.newSession.platformAndroid, local: true }));
      await ctx.step(L.captions.s5a, page => startSession(page, { platform: L.newSession.platformAndroid, local: true }));
      await ctx.step(L.captions.s5b, page => waitForSession(page, page.getByText(/Live Reload ativo · aparelho conectado/), 900000)); // só edita depois de o app abrir no aparelho e conectar
      // Espera a tela estabilizar (duas capturas iguais) para a comparação não pegar o app ainda carregando.
      let before = await screenHash(serial);
      for (let i = 0; i < 20; i++) { await ctx.page.waitForTimeout(3000); const next = await screenHash(serial); if (next === before) break; before = next; }
      await ctx.step(L.captions.s5c, async page => {
        const file = path.join(project, 'src/app/tab1/tab1.page.html');
        const html = await readFile(file, 'utf8');
        await writeFile(file, html.replace(/Tab 1/g, 'Tab 1 (demo)'));
        // Live Reload empurra a mudança: espera a tela do aparelho mudar (até 60 s).
        for (let i = 0; i < 30 && await screenHash(serial) === before; i++) await page.waitForTimeout(2000);
      });
      const after = await screenHash(serial);
      ctx.report.checks.push({ where: 'tela do aparelho mudou após salvar', changed: before !== after });
      if (before === after) throw new Error('A alteração não chegou ao aparelho (captura de tela idêntica): cena não concluída.');
    });
  },
};
