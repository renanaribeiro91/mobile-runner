import { LoaderCircle, RefreshCw } from 'lucide-react';
import { iconSize, PlatformIcon } from '../icons';
import { hostIsMac } from '../platform-labels';
import { connectionOf } from './PhoneTile';
import type { Phone } from './phone.types';

const SETUP = [
  { platform: 'android', name: 'Android', step: 'Pelo cabo: ligue a Depuração USB e aceite o aviso no celular. Pelo Wi-Fi: use a Depuração por Wi-Fi, na mesma rede.' },
  ...(hostIsMac ? [{ platform: 'ios', name: 'iPhone', step: 'Na primeira vez, conecte o cabo, desbloqueie e toque em Confiar. Depois funciona pelo cabo ou pelo Wi-Fi, na mesma rede.' }] : []),
];

/** The free place on the stage: the phones that can go there, and what to do when none shows up. */
export function ChoosePhone({ beside, phones, looking, known, onChoose, onLook, onHelp }: { beside: boolean; phones: Phone[]; looking: boolean; known: boolean; onChoose: (phone: Phone) => void; onLook: () => void; onHelp: () => void }) {
  return <div className="mirror-add" data-beside={beside || undefined}>
    <h2>{beside ? 'Colocar outro ao lado' : 'Escolha um celular'}</h2>
    {phones.length > 0 && !beside && <p>Clique em um para ver a tela dele. Não precisa de projeto nem de sessão.</p>}
    {!known && <p className="mirror-looking" role="status"><LoaderCircle className="spin" size={iconSize.md} aria-hidden="true" />Procurando celulares…</p>}
    {phones.length > 0 && <ul className="mirror-phones">{phones.map(phone => <li key={phone.id}>
      <button type="button" disabled={!phone.ready} aria-label={phone.ready ? `Espelhar ${phone.name}` : `${phone.name}: ${phone.missing}`} onClick={() => onChoose(phone)}>
        <PlatformIcon platform={phone.platform} size={iconSize.lg} />
        <span><strong>{phone.name}</strong><small data-missing={!phone.ready || undefined}>{phone.missing ?? connectionOf(phone)}</small></span>
        {phone.ready && <b>Espelhar</b>}
      </button></li>)}</ul>}
    {known && phones.length === 0 && <><p>{beside ? 'Nenhum outro celular encontrado.' : 'Nenhum celular encontrado.'} Ligue um e ele aparece aqui sozinho.</p>
      <ul className="mirror-setup">{SETUP.map(({ platform, name, step }) => <li key={platform}><PlatformIcon platform={platform} size={iconSize.lg} /><span><strong>{name}</strong>{step}</span></li>)}</ul></>}
    {known && <div className="mirror-help"><button type="button" aria-busy={looking} disabled={looking} onClick={onLook}><RefreshCw size={iconSize.sm} aria-hidden="true" />{looking ? 'Procurando…' : 'Procurar de novo'}</button>
      <button type="button" className="link" onClick={onHelp}>Como preparar o celular</button></div>}
  </div>;
}
