import { useEffect, useState } from 'react';
import type { PrerequisiteLink } from '../types/prerequisites.types';
import { load } from '../model/prerequisite-catalog';
import { PrerequisiteItem } from './PrerequisiteItem';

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
