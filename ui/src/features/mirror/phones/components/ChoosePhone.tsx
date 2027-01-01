import { LoaderCircle, RefreshCw } from 'lucide-react';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { PlatformIcon } from '../../../../shared/icons/components/PlatformIcon';
import { PhoneSetup } from '../../../phone-setup/components/PhoneSetup';
import { GuideSteps } from '../../../live-screen/stream/components/GuideSteps';
import { Disclosure } from '../../../../shared/text/components/Disclosure';
import type { ScreenGuide } from '../../../live-screen/stream/types/use-live-screen.types';
import { FROM_IPHONE } from '../constants/phone-tile.constants.ts';
import { startedOnPhone } from '../model/started-on-phone';
import { connectionOf } from '../model/phone-connection';
import type { Phone, SavedPhone } from '../types/phone.types';
import type { ComputerProblem } from '../types/use-phones.types';
import { ComputerNotice } from './ComputerNotice';
import { SavedPhones } from './SavedPhones';

/** The free place on the stage: the phones that can go there, and what to do when none shows up. */
export function ChoosePhone({ beside, phones, saved, computer, chosen, guide, looking, known, onChoose, onLook, onForget, onHelp }: { beside: boolean; phones: Phone[]; saved: SavedPhone[]; computer?: ComputerProblem; chosen: string[]; guide?: ScreenGuide; looking: boolean; known: boolean; onChoose: (phone: Phone) => void; onLook: () => void; onForget: (phone: SavedPhone) => void; onHelp: () => void }) {
  const waits = (phone: Phone) => startedOnPhone(phone) && !chosen.includes(phone.id);
  return <div className="mirror-add" data-beside={beside || undefined}>
    <h2>{beside ? 'Colocar outro ao lado' : 'Escolha um celular'}</h2>
    {!beside && phones.some(phone => !waits(phone)) && <p>Clique em um para ver a tela dele.</p>}
    {!known && <p className="mirror-looking" role="status"><LoaderCircle className="spin" size={iconSize.md} aria-hidden="true" />Procurando celulares…</p>}
    {phones.length > 0 && <ul className="mirror-phones">{phones.map(phone => waits(phone) ? <li key={phone.id} data-waiting>
      <PlatformIcon platform={phone.platform} size={iconSize.lg} />
      <span><strong>{phone.name}</strong><small>{connectionOf(phone)} · {FROM_IPHONE}</small></span></li> : <li key={phone.id}>
      <button type="button" disabled={!phone.ready} aria-label={phone.ready ? `Espelhar ${phone.name}` : `${phone.name}: ${phone.missing}`} onClick={() => onChoose(phone)}>
        <PlatformIcon platform={phone.platform} size={iconSize.lg} />
        <span><strong>{phone.name}</strong><small data-missing={!phone.ready || undefined}>{phone.missing ?? connectionOf(phone)}</small></span>
        {phone.ready && <b>Espelhar</b>}
      </button></li>)}</ul>}
    {known && phones.length === 0 && <p>{beside ? 'Nenhum outro celular encontrado.' : 'Nenhum celular encontrado.'}{!saved.length && ' Na primeira vez, o celular precisa ser liberado. Depois, ele aparece aqui sozinho.'}</p>}
    {computer && <ComputerNotice problem={computer} />}
    {saved.length > 0 && <SavedPhones phones={saved} onForget={onForget} />}
    {known && <div className="mirror-setup">{guide && phones.some(waits) && <div className="phone-setup"><Disclosure summary={guide.title}><GuideSteps guide={guide} /></Disclosure></div>}<PhoneSetup platform="android" title={phones.length ? 'Meu Android não aparece' : 'Preparar um Android'} /><PhoneSetup platform="ios" title={phones.length ? 'Meu iPhone não aparece' : 'Preparar um iPhone'} /></div>}
    {known && <div className="mirror-help"><button type="button" aria-busy={looking} disabled={looking} onClick={onLook}><RefreshCw size={iconSize.sm} aria-hidden="true" />{looking ? 'Procurando…' : 'Procurar de novo'}</button>
      <button type="button" className="link" onClick={onHelp}>Ver o guia</button></div>}
  </div>;
}
