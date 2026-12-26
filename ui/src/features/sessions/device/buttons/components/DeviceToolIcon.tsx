import { ArrowLeft, Grid2X2, House } from 'lucide-react';

export function DeviceToolIcon({ kind }: { kind: 'back' | 'home' | 'apps' }) {
  const Icon = { back: ArrowLeft, home: House, apps: Grid2X2 }[kind];
  return <Icon size={18} strokeWidth={1.7} aria-hidden="true" />;
}
