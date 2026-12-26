import { WAITING } from '../constants/phone-setup.constants.ts';
import type { Platform, Listed } from '../types/phone-setup.types';
import { PhoneSetup } from './PhoneSetup';

/** Under a list of devices: the phone that waits for the person, said without opening the list, and how to bring one that is missing. */
export function MissingPhone({ platform, devices }: { platform: Platform; devices: Listed[] | null }) {
  const waiting = devices?.filter(device => WAITING.includes(device.state)) ?? [];
  return <>
    {waiting.map(device => <p key={device.id} className="notice" data-tone="warn" role="status"><strong>{device.name}</strong>: {device.view?.reason ?? 'libere este computador na tela dele.'}</p>)}
    <PhoneSetup platform={platform} title={platform === 'android' ? 'Meu celular Android não aparece' : 'Meu iPhone não aparece'} />
  </>;
}
