import { labels as L } from './labels.mjs';
import { cloneDemoProject } from '../environment/env.mjs';
import { openNav } from './flows.mjs';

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
