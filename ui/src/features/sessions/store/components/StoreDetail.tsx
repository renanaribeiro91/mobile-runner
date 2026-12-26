import { DataTree } from '../../logs/values/tree/components/DataTree';
import type { Snapshot } from '../types/store.types';
import { StateChange } from './StateChange';
import { RawState } from './RawState';
import { FormatToggle } from './FormatToggle';

/** The state after one action and what the action changed, as a tree or as the original JSON. */
export function StoreDetail({ detail, raw, setRaw, rawDiff, setRawDiff }: { detail: Snapshot; raw: boolean; setRaw: (raw: boolean) => void; rawDiff: boolean; setRawDiff: (raw: boolean) => void }) {
  const changes = detail.diff ?? [];
  return <>
    <div className="store-state-head"><h3>O que mudou</h3>{changes.length > 0 && <FormatToggle label="Formato do que mudou" raw={rawDiff} set={setRawDiff} />}</div>
    {!changes.length ? <p className="hint">Esta ação não mudou o estado.</p>
      : rawDiff ? <div className="store-json"><RawState value={changes} /></div> : <ul className="store-diff">{changes.map(item => <StateChange key={item.path} item={item} />)}</ul>}
    <div className="store-state-head"><h3>Estado depois da ação</h3><FormatToggle label="Formato do estado" raw={raw} set={setRaw} /></div>
    <div className="store-json">{raw ? <RawState value={detail.state} /> : <DataTree value={detail.state} />}</div>
  </>;
}
