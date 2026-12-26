import { labels as L } from '../lib/scene/labels.mjs';
import { runScene } from '../lib/scene/scene.mjs';
import { skip } from '../lib/environment/env.mjs';
import { startWebSession } from './03-navegador.mjs';

export default {
  id: '06', name: 'compartilhar', title: 'Compartilhar',
  run: async opts => {
    // Leitura do QR depende de outra pessoa/aparelho na mesma rede: exige confirmação explícita.
    if (process.env.MR_VIDEO_SECOND_DEVICE !== '1') skip('sem segundo dispositivo confirmado (defina MR_VIDEO_SECOND_DEVICE=1 com outro aparelho na mesma rede de demonstração e câmera para o QR)');
    return runScene({ ...opts, id: '06', name: 'compartilhar', title: 'Compartilhar' }, async ctx => {
      await startWebSession(ctx);
      await ctx.step(L.captions.s6b, async page => {
        await page.getByRole('button', { name: L.sessions.share, exact: true }).click();
        await page.getByRole('img', { name: L.sessions.qr }).waitFor({ timeout: 30000 });
      });
      // Tempo para o operador ler o QR no outro aparelho e confirmar o acesso real.
      await ctx.step('Leia o QR no outro dispositivo', page => page.waitForTimeout(Number(process.env.MR_VIDEO_SHARE_HOLD_MS ?? 30000)));
      await ctx.step(L.captions.s6c, async page => {
        await page.getByRole('button', { name: L.sessions.stopShare, exact: true }).click();
        await page.getByRole('img', { name: L.sessions.qr }).waitFor({ state: 'detached', timeout: 15000 });
      });
    });
  },
};
