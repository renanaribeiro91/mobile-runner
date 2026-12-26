import { ask } from '../../../../../shared/runner/model/runner';
import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { errorOf, messageFor } from '../../../../../shared/runner/model/runner-error';
import type { Share } from '../types/share-session.types';
import { setShare } from '../model/share-store';
import { useShare } from '../hooks/use-share';

/** Opt-in LAN sharing of one running web session: the control sits with the session actions. */
export function ShareButton({ sessionId }: { sessionId: string }) {
  const [busy, setBusy] = useState(false);
  const share = useShare(sessionId);

  async function toggle() {
    setBusy(true);
    try { setShare(sessionId, await ask<Share>('session.share', { sessionId, enabled: !share.enabled })); }
    catch (failure) {
      const { code, reason } = errorOf(failure);
      setShare(sessionId, { ...share, error: reason ?? messageFor(code) });
    }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" disabled={busy} data-testid="session-share" title={share.enabled ? 'Link temporário para a mesma rede. Quem tiver o link acessa esta sessão; pare o compartilhamento para revogar.' : 'Cria um link temporário para abrir esta sessão em outro aparelho, na mesma rede.'} onClick={() => { void toggle(); }}>
      <Share2 size={iconSize.md} aria-hidden="true" />{share.enabled ? 'Parar compartilhamento' : 'Compartilhar na rede local'}
    </button>
  </>;
}
