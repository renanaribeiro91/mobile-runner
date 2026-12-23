import type { ReactElement } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';

export function DeviceTooltip({ label, children }: { label: string; children: ReactElement }) {
  return <Tooltip.Root><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal>
    <Tooltip.Content className="tooltip" sideOffset={6}>{label}</Tooltip.Content>
  </Tooltip.Portal></Tooltip.Root>;
}
