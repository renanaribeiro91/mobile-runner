import { invoke } from '../../../shared/runner/runner';
import { useEffect, useState } from 'react';
export type PrerequisiteLink = { code: string; title: string; url: string | null; instructions: string[]; installId?: string | null };
type Action = { code: string; title: string; installUrl?: string; configureUrl?: string; instructions: string[]; installId?: string | null };
/** Plan checks that map to a catalog item. */
export const planCodes: Record<string, string> = { node: 'NODE_REQUIRED', registry: 'REGISTRY_ACCESS_REQUIRED', disk: 'DISK_SPACE_REQUIRED' };
/** The catalog entry that says what to do about a plan check: a registry that does not answer is the network's matter, only a refusal is the token's. */
export const catalogCodeOf = (item: { id: string; code?: string }) => item.id === 'registry'
  ? (item.code === 'REGISTRY_AUTH_MISSING' ? 'REGISTRY_ACCESS_REQUIRED' : item.code === 'REGISTRY_UNREACHABLE' ? 'PROJECT_NETWORK_REQUIRED' : undefined) : planCodes[item.id] ?? (item.code === 'XCODE_REQUIRED' ? item.code : undefined);
/** Titles of the plan checks, shared by the new session and the project requirements. */
export const checkTitles: Record<string, string> = {
  branch: 'Código-fonte', node: 'Node do projeto', registry: 'Download das dependências (npm)', config: 'Configuração do ambiente',
  stage: 'Ambiente', workspace: 'Preparação do app', remote: 'Outro projeto conectado', platform: 'Plataforma',
  disk: 'Espaço em disco', port: 'Porta do servidor', device: 'Aparelho', toolchain: 'Ferramentas de build',
};
let catalog: Promise<Map<string, PrerequisiteLink>> | null = null;
// Links come from the core catalog (prerequisite-catalog.mjs); the UI never hard-codes them.
const load = () => catalog ??= (invoke('prerequisites.catalog', {}) as Promise<{ prerequisites: Action[] }>)
  .then(result => new Map(result.prerequisites.map(item => [item.code, { code: item.code, title: item.title, url: item.installUrl ?? item.configureUrl ?? null, instructions: item.instructions, installId: item.installId }])))
  .catch(error => { catalog = null; throw error; });
export function PrerequisiteItem({ item }: { item: PrerequisiteLink }) {
  return <li><strong>{item.title}</strong>{item.instructions.length > 0 && <>: {item.instructions.join(' ')}</>}{item.url && <> <a href={item.url} target="_blank" rel="noreferrer">Ver como instalar</a></>}</li>;
}
export function PrerequisiteLinks({ codes }: { codes: string[] }) {
  const [items, setItems] = useState<PrerequisiteLink[]>([]);
// biome-ignore lint/correctness/useExhaustiveDependencies: codes.join(',') mantém a dependência estável enquanto a lista não muda de conteúdo.
  useEffect(() => {
    let active = true;
    if (!codes.length) { setItems([]); return; }
    void load().then(map => { if (active) setItems(codes.flatMap<PrerequisiteLink>(code => map.get(code) ?? (code === 'TOOLCHAIN_UNMAPPED' ? [{ code, title: 'Ferramenta sem link cadastrado', url: null, instructions: [] }] : []))); }).catch(() => { if (active) setItems([]); });
    return () => { active = false; };
  }, [codes.join(',')]);
  if (!items.length) return null;
  return <div role="note"><p>Instale ou configure o que falta e verifique novamente:</p><ul className="notes">{items.map(item => <PrerequisiteItem key={item.code} item={item} />)}</ul></div>;
}
export function useCatalog() {
  const [map, setMap] = useState<Map<string, PrerequisiteLink>>(new Map());
  useEffect(() => { let active = true; void load().then(value => { if (active) setMap(value); }).catch(() => {}); return () => { active = false; }; }, []);
  return map;
}
export type RequirementsFocus = { kind: 'project'; repositoryId: string; stage?: string; platform?: string; variant?: string; tab?: 'config' | 'values'; key?: string };
export function ReadinessBadge({ missing }: { missing: number | null }) {
  if (missing === null) return null;
  return <span className="badge" data-tone={missing ? 'danger' : 'ok'}>{missing ? `${missing === 1 ? 'Falta 1 item' : `Faltam ${missing} itens`}` : 'Pronto'}</span>;
}
