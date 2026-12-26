import { useState } from 'react';
import { Disclosure } from '../../../shared/text/components/Disclosure';
import { hostIsMac } from '../../../shared/platforms/model/platform-labels';
import '../styles/phone-setup.css';
import type { Platform } from '../types/phone-setup.types';
import { AndroidSteps } from './AndroidSteps';
import { IphoneSteps } from './IphoneSteps';

/** What each phone needs once to be used here, in the same words wherever a phone is chosen. */
export function PhoneSetup({ platform, title }: { platform: Platform; title: string }) {
  const [open, setOpen] = useState(false);
  if (platform === 'ios' && !hostIsMac) return null;
  return <div className="phone-setup"><Disclosure summary={title} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>{open && (platform === 'android' ? <AndroidSteps /> : <IphoneSteps />)}</Disclosure></div>;
}
