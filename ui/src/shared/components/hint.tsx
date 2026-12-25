import * as Tooltip from '@radix-ui/react-tooltip';
import { Info } from 'lucide-react';

/** The one ⓘ: sits right after the <label> (or page title) it explains and reads as "Sobre {label}". */
export function Hint({ text, label = 'esta página' }: { text: string; label?: string }) {
  return <Tooltip.Provider delayDuration={150}><Tooltip.Root>
    <Tooltip.Trigger asChild>
      <button type="button" className="ghost hint-trigger" aria-label={`Sobre ${label}`}>
        <Info size={16} aria-hidden="true" /></button>
    </Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="tooltip" side="bottom" align="start" sideOffset={6}>{text}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>;
}
