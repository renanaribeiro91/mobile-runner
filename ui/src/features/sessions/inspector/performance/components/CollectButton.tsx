import { Trash2 } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { useBrief } from '../../../../../shared/timing/hooks/use-brief';
import { COLLECT_REST_MS } from '../constants/performance-panel.constants.ts';

export function CollectButton({ onCollect }: { onCollect: () => void }) {
  const [resting, setResting] = useBrief(false, COLLECT_REST_MS);
  return <button type="button" disabled={resting} onClick={() => { setResting(true); onCollect(); }}><Trash2 size={iconSize.md} aria-hidden="true" />Coletar lixo</button>;
}
