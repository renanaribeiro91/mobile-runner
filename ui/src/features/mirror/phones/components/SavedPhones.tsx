import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { PlatformIcon } from '../../../../shared/icons/components/PlatformIcon';
import { Disclosure } from '../../../../shared/text/components/Disclosure';
import type { SavedPhone } from '../types/phone.types';

/** The phones already used here that this computer does not see now: nothing is wrong with them, so each one only says how it comes back when opened. */
export function SavedPhones({ phones, onForget }: { phones: SavedPhone[]; onForget: (phone: SavedPhone) => void }) {
  return <section className="mirror-saved" aria-labelledby="mirror-saved-title">
    <h3 id="mirror-saved-title">Salvos</h3>
    <ul>{phones.map(phone => <li key={phone.id}>
      <Disclosure summary={<><PlatformIcon platform={phone.platform} size={iconSize.md} /><strong>{phone.name}</strong><small>Fora de alcance</small></>}>
        <p>Desbloqueie o celular e ligue o cabo, ou coloque-o no mesmo Wi-Fi deste computador. Ele volta para a lista sozinho.</p>
        <button type="button" className="link" aria-label={`Esquecer ${phone.name}`} onClick={() => onForget(phone)}>Esquecer</button>
      </Disclosure></li>)}</ul>
  </section>;
}
