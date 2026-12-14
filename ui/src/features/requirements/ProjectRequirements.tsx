import { Settings } from 'lucide-react';
import { hostIsMac, hostPlatforms, platformLabels } from '../platform-labels';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { errorOf, messageFor } from '../../runner-error';
import { firstRunnable, orderedStages, stageLabel, type Cells } from '../stages';
import { CheckRow } from '../check-row';
import { Hint } from '../hint';
import { lastChoice } from '../last-choice';
import { InstallTool, targetFor, type InstallTarget, type Installer } from '../install-tool';
import { catalogCodeOf, checkTitles, useCatalog, type PrerequisiteLink, type RequirementsFocus } from '../prerequisites';

type Repository = { id: string; manifest: { stages: Record<string, unknown>; platforms: Record<string, object | null>; variants: string[] } };
type Row = { key: string; title: string; what?: string; quiet?: boolean; settings?: boolean; status: 'ok' | 'warn' | 'missing'; detail: string; code?: string | null; action?: React.ReactNode; target?: InstallTarget | null };
type PlanItem = { id: string; status: string; message?: string; code?: string; version?: string; waiting?: boolean; what?: string; quiet?: boolean; action?: { kind?: string; installId?: string; version?: string } };

// Machine-wide checks (tools, package server, disk) live once, in Ajustes; this page only points there.
const machineChecks = new Set(['registry', 'disk', 'toolchain']);
const internalCode = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/;
const call = <T,>(channel: string, payload: object = {}) => window.runner.invoke(channel, payload) as Promise<T>;
const statusOf = (value: string): Row['status'] => value === 'ok' ? 'ok' : value === 'warn' || value === 'pending' ? 'warn' : 'missing';
const stateLabels = { ok: 'Pronto', warn: 'Atenção', missing: 'Falta' } as const;

export type Target = 'config' | 'values';
export type ConfigureTarget = { tab: Target; stage?: string; key?: string };
const targetLabels: Record<Target, string> = { config: 'Abrir configuração', values: 'Configurar variáveis' };

export function ProjectRequirements({ focus, installer, onConfigure, onOpenSettings, onHowTo, repository, availability, selection }: {
  availability?: Cells; selection: { sourceMode: 'local' | 'ref'; ref?: string }; installer: Installer; focus: RequirementsFocus | null; onConfigure: (target: ConfigureTarget) => void; onOpenSettings: () => void; onHowTo?: () => void; repository: Repository;
}) {
  const catalog = useCatalog(), heading = useRef<HTMLHeadingElement>(null);
  const chosen = focus?.repositoryId === repository.id ? focus : null;
  const { stages, platforms, variants } = repository.manifest;
  const remembered = lastChoice(repository.id);
  const variant = chosen?.variant ?? variants[0] ?? '';
  const available = hostPlatforms(platforms);
  const runs = (stage?: string, platform?: string) => Boolean(stage && platform && stage in stages && available.includes(platform) && (!availability || availability[variant]?.[stage]?.[platform]?.available));
  // What the person asked to see wins; otherwise the last choice if it still runs, else the first combination the contract configures.
  const runnable = firstRunnable(availability, variant, available.includes('web') ? ['web', ...available.filter(name => name !== 'web')] : available);
  // Nothing in the file runs anywhere yet: that is the one true fact to show, not a list of every combination left out.
  const nothingRuns = Boolean(availability) && !runnable && !chosen?.stage;
  const pick = chosen?.stage ? { stage: chosen.stage, platform: chosen.platform } : runs(remembered.stage, remembered.platform) ? remembered : runnable;
  const stage = pick?.stage && pick.stage in stages ? pick.stage : orderedStages(stages)[0] || '';
  const platform = pick?.platform && available.includes(pick.platform) ? pick.platform : (available.includes('web') ? 'web' : available[0]) || 'web';
  const [rows, setRows] = useState<Row[] | null>(null), [unverified, setUnverified] = useState(0), [failure, setFailure] = useState('');
  const latest = useRef(0);

// biome-ignore lint/correctness/useExhaustiveDependencies: só quando o foco muda, para rolar até o título uma vez.
  useEffect(() => {
    if (!chosen || chosen.tab) return;
    heading.current?.scrollIntoView({ block: 'start' }); heading.current?.focus();
  }, [focus]);
  const link = (code?: string | null) => (code && catalog.get(code)) || null;
  async function verify(fresh = false) {
    const request = ++latest.current;
    setFailure('');
    try {
      const plan = await call<{ items?: PlanItem[]; missingConfig?: string[] }>('session.plan', { repositoryId: repository.id, stage, platform, variant, ...selection, ...(fresh ? { fresh: true } : {}) });
      if (request !== latest.current) return;
      const items = plan.items ?? [];
      // The Ajustes button shows once, on the first item whose fix lives there; a registry that does not answer needs the network, not Ajustes.
      let settingsShown = false;
      const installIdOf = (item: PlanItem) => item.action?.kind === 'install-tool' ? item.action.installId : link(catalogCodeOf(item))?.installId;
      // With Java missing too, the SDK and emulator installs bring it first.
      const jdkMissing = items.some(item => item.status !== 'ok' && installIdOf(item) === 'jdk');
      const next: Row[] = items.filter(item => item.status !== 'pending' && !(machineChecks.has(item.id) && item.status === 'ok')).map(item => {
        const coded = internalCode.test(item.message ?? '');
        const notConfigured = item.code === 'PROJECT_PLATFORM_NOT_CONFIGURED';
        const inSettings = item.status !== 'ok' && machineChecks.has(item.id) && !(item.id === 'registry' && item.code !== 'REGISTRY_AUTH_MISSING');
        const settings = inSettings && !settingsShown;
        if (settings) settingsShown = true;
        return { key: `plan-${item.id}`, title: notConfigured ? 'Configuração do projeto' : checkTitles[item.id] ?? 'Verificação do projeto', what: item.what, quiet: item.quiet, status: statusOf(item.status), detail: coded ? messageFor(item.code ?? 'CORE_FAILURE') : item.message ?? '',
          code: catalogCodeOf(item),
          target: item.action?.kind === 'install-tool' && item.status !== 'ok' ? targetFor(item.action.installId, item.action.version ?? item.version, jdkMissing) : machineChecks.has(item.id) ? null : targetFor(link(catalogCodeOf(item))?.installId, item.version, jdkMissing),
          // A ready item has nothing to do: its button would only repeat the tabs above.
          action: item.status === 'ok' ? undefined : item.code === 'JAVA_SLOW' ? <button type="button" onClick={() => { void verify(true); }}>Verificar de novo</button> : notConfigured ? <>{<button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>}{onHowTo && <button type="button" className="link" onClick={onHowTo}>Como configurar</button>}</>
            : settings ? <button type="button" onClick={onOpenSettings}><Settings size={16} aria-hidden="true" />Abrir Ajustes</button>
            : item.id === 'config' ? <button type="button" onClick={() => onConfigure({ tab: 'values', stage })}>{targetLabels.values}</button>
            : item.id === 'stage' ? <button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>
            : undefined };
      });
      for (const key of plan.missingConfig ?? []) next.push({ key: `config-${key}`, title: `Falta a variável ${key}`, status: 'warn', detail: '', action: <button type="button" onClick={() => onConfigure({ tab: 'values', stage, key })}>Informar valor</button> });
      setUnverified(items.filter(item => item.status === 'pending').length);
      setRows(next);
    } catch (error) { if (request === latest.current) setFailure(messageFor(errorOf(error).code)); }
  }
// biome-ignore lint/correctness/useExhaustiveDependencies: focus refaz a verificação ao voltar para a tela; verify lê os mesmos valores da lista.
  useEffect(() => { if (!nothingRuns) void verify(); }, [repository.id, stage, platform, variant, focus, nothingRuns, selection.sourceMode, selection.ref]);
  // The machine changes while the screen stays open (VPN on, space freed): coming back to the window or the network re-reads the plan.
// biome-ignore lint/correctness/useExhaustiveDependencies: verify lê os mesmos valores da lista acima.
  useEffect(() => {
    if (nothingRuns) return;
    // Coming back to the window re-reads the plan with what is kept; only a click asks for fresh answers.
    const again = () => { void verify(); };
    window.addEventListener('focus', again); window.addEventListener('online', again);
    return () => { window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [repository.id, stage, platform, variant, nothingRuns, selection.sourceMode, selection.ref]);

  const pending = rows?.filter(row => row.status !== 'ok') ?? [], completed = rows?.filter(row => row.status === 'ok' && !row.quiet) ?? [];
  const missing = pending.some(row => row.status === 'missing');
  const summary = failure ? 'Não foi possível verificar' : rows === null ? 'Verificando…' : pending.length === 0 ? (unverified ? 'Verificando o projeto…' : 'Pronto para rodar')
    : missing ? 'Ainda não dá para rodar' : `Pronto para rodar, com ${pending.length === 1 ? 'um aviso' : `${pending.length} avisos`}`;
  const tone = failure ? 'blocked' : rows === null || unverified ? 'warn' : pending.length === 0 ? 'ok' : missing ? 'blocked' : 'warn';
  const renderRow = (row: Row) => {
    const item: PrerequisiteLink | null = row.status !== 'ok' ? link(row.code) : null;
    const hasCode = internalCode.test(row.detail);
    return <CheckRow key={row.key} state={row.status} label={stateLabels[row.status]} title={row.title}>
      {row.what && <span>{row.what}</span>}
      {row.detail && <span>{hasCode ? messageFor('CORE_FAILURE') : row.detail}</span>}
      {item?.instructions.map(instruction => <span key={instruction}>{instruction}</span>)}
      {(row.action || row.target || item?.url) && <span className="inline">{row.action}{row.target && <InstallTool target={row.target} installer={installer} />}{!row.target && item?.url && <a href={item.url} target="_blank" rel="noreferrer">Abrir instruções de instalação</a>}</span>}
    </CheckRow>;
  };
  if (nothingRuns) return <section aria-labelledby="project-requirements-title" className="requirements">
    <h2 id="project-requirements-title" ref={heading} tabIndex={-1} className="sr-only">Como rodar</h2>
    <div className="notice" role="status"><span>O arquivo do projeto nesta versão ainda não configura nenhuma plataforma ({hostIsMac ? 'Navegador, Android ou iPhone' : 'Navegador ou Android'}) em nenhum ambiente.</span>
      <button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>{onHowTo && <button type="button" className="link" onClick={onHowTo}>Como configurar</button>}</div>
  </section>;
  return <section aria-labelledby="project-requirements-title" className="requirements">
    <h2 id="project-requirements-title" ref={heading} tabIndex={-1}><span className="state" data-state={tone}>{summary}</span></h2>
    <p className="hint">Para {stageLabel(stages, stage)} no {platformLabels[platform] ?? platform}<Hint text="Esta verificação vale para o ambiente e a plataforma mostrados. Para outra combinação, use Nova sessão." label="esta verificação" /></p>
    {failure && <div role="alert" className="notice"><span>{failure}</span><button type="button" onClick={() => { void verify(true); }}>Tentar de novo</button></div>}
    <div aria-live="polite">{pending.length > 0 && <ul className="checks">{pending.map(renderRow)}</ul>}</div>
    {completed.length > 0 && <details><summary>Itens verificados ({completed.length})</summary><ul className="checks">{completed.map(renderRow)}</ul></details>}
  </section>;
}
