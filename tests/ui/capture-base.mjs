import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const repo = path.resolve(import.meta.dirname, '../..');
const out = path.join(repo, 'tests/ui/evidence/2026-11-14');
await mkdir(out, { recursive: true });
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
const { createProjectRepo } = await import(path.join(repo, 'tests/ui/project-fixture.mjs'));
const root = await mkdtemp(path.join(os.tmpdir(), 'mr-ui-audit-'));
const fixture = await createProjectRepo(path.join(root, ...Array.from({ length: 5 }, (_, i) => `pasta-de-trabalho-${i}-${'longo'.repeat(6)}`), 'photo-gallery'));
const app = await electron.launch({ args: [repo], cwd: repo, env: { ...process.env, MR_DATA_DIR: root } });
const pages = [['Ajustes', 'prerequisitos'], ['Projetos', 'repositorios'], ['Nova sessão', 'nova-sessao'], ['Sessões', 'sessoes-logs'], ['Ajuda', 'ajuda']];
const output = {};
try {
  const page = await app.firstWindow();
  await page.waitForFunction(() => Boolean(window.runner?.invoke));
  const added = await page.evaluate(fixturePath => window.runner.invoke('catalog.add', {path:fixturePath}), fixture);
  console.log('FIXTURE:', JSON.stringify(added).slice(0,320));
  await page.reload();
  page.on('pageerror', e => console.error('PAGEERROR:', e.message));
  await page.evaluate(() => document.fonts.ready);
  for (const theme of ['dark', 'light']) {
    await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: theme === 'dark' ? 'Tema escuro' : 'Tema claro' }).click();
    output[theme] = {};
    for (const width of [360, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [label, slug] of pages) {
      await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: label, exact: true }).click();
      await page.getByRole('heading', { name: label, level: 1 }).first().waitFor();
      if (slug === 'prerequisitos') {
        await page.getByRole('button', {name:/Verificar de novo|Verificar ferramentas/}).first().waitFor();
        await page.waitForFunction(() => ![...document.querySelectorAll('button')].some(b => b.textContent?.includes('Verificando…')));
      }
      if (slug === 'repositorios') {
        const configure = page.getByRole('button', {name:/Abrir photo-gallery/i});
        if (!(await page.getByRole('tab', {name:'Visão geral'}).isVisible())) {
          await configure.first().waitFor({timeout:12000});
          await configure.first().click();
        }
        await page.getByRole('tab', {name:'Visão geral'}).waitFor();
      }
      if (slug === 'nova-sessao') await page.locator('#new-session-repository').waitFor();
      if (slug === 'sessoes-logs') await page.locator('section[aria-labelledby="sessions-title"]').waitFor();
      if (slug === 'ajuda') await page.locator('input[type="search"]').first().waitFor();
      await page.waitForTimeout(300);
      const audit = await page.evaluate(() => {
        const isVisible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden]'); };
        const rows = [...document.querySelectorAll('button,input,select,textarea,[role="button"]')].filter(isVisible).map(el => {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          const label = (el.labels && [...el.labels].map(x => x.textContent.trim()).join(' ')) || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim().replace(/\s+/g,' ').slice(0,45) || el.getAttribute('placeholder') || '';
          return {tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '', label, id: el.id || '', classes: String(el.className).slice(0,80), height: Math.round(r.height*10)/10, width: Math.round(r.width), x: Math.round(r.x), y: Math.round(r.y), font: s.fontSize, padding: s.padding, radius: s.borderRadius, border: s.borderTopColor, outline: s.outlineStyle, disabled: el.disabled ?? false };
        });
        const tokens = Object.fromEntries(['bg','surface','surface-2','surface-hover','surface-active','line','line-strong','field-border','text','muted','placeholder','accent','accent-hover','on-accent','ok','warn','danger','focus','log-bg','log-text'].map(k => [k, getComputedStyle(document.documentElement).getPropertyValue('--'+k).trim()]));
        const small = [...document.querySelectorAll('main *')].filter(isVisible).filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).filter(el => parseFloat(getComputedStyle(el).fontSize) < 13).slice(0,35).map(el => ({t:el.textContent.trim().slice(0,45),f:getComputedStyle(el).fontSize,c:el.className}));
        return {controls:rows, smallText:small, tokens, overflow: document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth, documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
      });
      output[theme][`${slug}-${width}`] = audit;
      const target = path.join(out, `${slug}-${theme}${width === 1280 ? '' : `-${width}`}.png`);
      await page.screenshot({path:target,fullPage:true,animations:'disabled'});
      const counts = Object.fromEntries(['select','input','button','textarea'].map(tag=>[tag,audit.controls.filter(c=>c.tag===tag).length]));
      const exceptions = audit.controls.filter(c=>['select','input','button'].includes(c.tag) && c.type!=='checkbox' && c.type!=='radio' && c.type!=='file' && c.height!==36 && !(c.classes.includes('theme-switch')));
      console.log(JSON.stringify({theme,width,screen:slug,counts,exceptionCount:exceptions.length,exceptions:exceptions.slice(0,15),smallText:audit.smallText.slice(0,10),overflow:audit.overflow,documentOverflow:audit.documentOverflow,screenshot:target}));
      if (audit.overflow > 1 || audit.documentOverflow > 1) throw new Error(`Horizontal overflow: ${slug} ${theme} ${width}px (${audit.overflow}, ${audit.documentOverflow})`);
    }
    }
  }
  await writeFile(path.join(out, 'audit.json'), JSON.stringify(output, null, 2));
} finally { await app.close(); await rm(root, { recursive:true, force:true }); }
