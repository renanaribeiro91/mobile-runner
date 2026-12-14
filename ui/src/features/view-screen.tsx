import { useState } from 'react';
import { Monitor } from 'lucide-react';
import { iconSize } from './icons';
import { DeviceScreen } from './sessions/DeviceScreen';

export type DeviceView = { available: true } | { available: false; reason: string };

/** "Ver tela" of the chosen device with no session: the same button and the same limit text for every kind of device, from what the device's adapter says. */
export function ViewScreen({ platform, device }: { platform: 'android' | 'ios'; device?: { id: string; name: string; view?: DeviceView } }) {
  const [shown, setShown] = useState('');
  if (!device?.view) return null;
  if (!device.view.available) return <p className="hint" data-testid="view-limit">Ver tela indisponível: {device.view.reason}</p>;
  const open = shown === device.id;
  return <div className="view-screen" data-testid="view-screen">
    <div className="actions"><button type="button" aria-expanded={open} onClick={() => setShown(open ? '' : device.id)}><Monitor size={iconSize.md} aria-hidden="true" />{open ? 'Fechar tela' : 'Ver tela'}</button></div>
    {open && <DeviceScreen key={device.id} sessionId={`view:${device.id}`} view={{ platform, device: device.id }} deviceName={device.name} kind={platform === 'android' ? 'Android' : 'iPhone'} />}
  </div>;
}
