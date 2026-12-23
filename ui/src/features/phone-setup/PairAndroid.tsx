import { useState } from 'react';
import { invoke } from '../../runner';
import { explain } from '../../runner-error';

/** The code the phone shows; the phone then appears in the list by itself. */
export function PairAndroid() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const ready = /^\d{6}$/.test(code) && !busy;
  async function pair() {
    if (!ready) return;
    setBusy(true); setSaid(null);
    try { await invoke('devices.pair', { code }); setCode(''); setSaid({ ok: true, text: 'Pronto. O celular já está na lista e não pede o código de novo.' }); }
    catch (error) { setSaid({ ok: false, text: explain(error) }); }
    finally { setBusy(false); }
  }
  return <>
    <span className="phone-code"><input aria-label="Código que aparece no celular" placeholder="000000" inputMode="numeric" autoComplete="off" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void pair(); } }} />
      <button type="button" disabled={!ready} aria-busy={busy} onClick={() => { void pair(); }}>{busy ? 'Conectando…' : 'Conectar'}</button></span>
    {said && <span className="notice" data-tone={said.ok ? 'ok' : 'warn'} role="status">{said.text}</span>}
  </>;
}
