import { DataTree } from '../../logs/detail/components/ValueTree';
import type { Diff, Snapshot } from '../types/store.types';

function Change({ item }: { item: Diff }) {
  return <li data-kind={item.kind}><code>{item.path}</code> {item.kind === 'changed'
    ? <><DataTree value={item.before} /><span className="store-arrow" aria-label="virou">→</span><DataTree value={item.after} /></>
    : item.kind === 'added' ? <><span className="store-kind">adicionado</span><DataTree value={item.after} /></> : <span className="store-kind">removido</span>}</li>;
}

const Raw = ({ value }: { value: unknown }) => <pre className="store-raw">{JSON.stringify(value, null, 2)}</pre>;

/** The state after one action and what the action changed, as a tree or as the original JSON. */
export function StoreDetail({ detail, raw, setRaw, rawDiff, setRawDiff }: { detail: Snapshot; raw: boolean; setRaw: (raw: boolean) => void; rawDiff: boolean; setRawDiff: (raw: boolean) => void }) {
  const changes = detail.diff ?? [];
  return <>
    <div className="store-state-head"><h3>O que mudou</h3>{changes.length > 0 && <FormatToggle label="Formato do que mudou" raw={rawDiff} set={setRawDiff} />}</div>
    {!changes.length ? <p className="hint">Esta ação não mudou o estado.</p>
      : rawDiff ? <div className="store-json"><Raw value={changes} /></div> : <ul className="store-diff">{changes.map(item => <Change key={item.path} item={item} />)}</ul>}
    <div className="store-state-head"><h3>Estado depois da ação</h3><FormatToggle label="Formato do estado" raw={raw} set={setRaw} /></div>
    <div className="store-json">{raw ? <Raw value={detail.state} /> : <DataTree value={detail.state} />}</div>
  </>;
}

function FormatToggle({ label, raw, set }: { label: string; raw: boolean; set: (raw: boolean) => void }) {
  return <fieldset className="segmented"><legend className="sr-only">{label}</legend>
    <button type="button" className="segment" aria-pressed={!raw} onClick={() => set(false)}>Formatado</button>
    <button type="button" className="segment" aria-pressed={raw} onClick={() => set(true)}>Original</button>
  </fieldset>;
}
