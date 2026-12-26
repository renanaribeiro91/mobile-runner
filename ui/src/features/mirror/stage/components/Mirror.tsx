import { useEffect, useState, type ReactNode } from 'react';
import { Smartphone } from 'lucide-react';
import { explain } from '../../../../shared/runner/model/runner-error';
import { SavedNotice } from '../../../../shared/saved-file/components/saved-file';
import { ChoosePhone } from '../../phones/components/ChoosePhone';
import { MirrorActions } from '../../capture/components/MirrorActions';
import { PhoneTile } from '../../phones/components/PhoneTile';
import { useMirrorCapture } from '../../capture/hooks/use-mirror-capture';
import { usePhones } from '../../phones/hooks/use-phones';
import { useStage } from '../hooks/use-stage';
import '../styles/mirror.css';

/** Real phones side by side, with no project and no session: to compare, to present and to record both in one video. */
export function Mirror({ title, active, onOpenGuide }: { title: ReactNode; active: boolean; onOpenGuide: (file: string) => void }) {
  const [notice, setNotice] = useState('');
  const [presenting, setPresenting] = useState(false);
  const stage = useStage();
  const { found, looking, read } = usePhones(active, setNotice);
  const { recording, elapsed, toggle, capture, saved, keep } = useMirrorCapture({ stage, read, setNotice });
  const { on } = stage;
  const empty = on.length === 0, limit = found?.limit ?? 0;
  useEffect(() => { if (empty) setPresenting(false); }, [empty]);
  useEffect(() => {
    if (!presenting) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setPresenting(false); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [presenting]);
  return <div className="mirror" data-presenting={presenting || undefined}>
    <header className="mirror-head">{title}
      {!empty && <MirrorActions several={on.length > 1} liveCount={stage.liveCount} recording={recording} elapsed={elapsed} onSwap={stage.swap} onRecord={toggle} onPresent={() => setPresenting(true)}
        onCapture={() => { void capture().catch(error => setNotice(explain(error))); }} />}</header>
    {empty && <p className="page-description">Veja a tela dos seus celulares aqui, lado a lado, para comparar, apresentar ou gravar.</p>}
    {notice && <p className="mirror-notice" role="status">{notice}</p>}
    {saved && !presenting && <SavedNotice saved={saved} />}
    <section className="mirror-stage" data-count={on.length} aria-label="Celulares espelhados">
      {on.map(phone => <PhoneTile key={phone.id} phone={phone} keep={keep} onTile={stage.onTile} onRemove={() => stage.remove(phone.id)} />)}
      {(!found || on.length < limit) && <ChoosePhone beside={!empty} phones={(found?.phones ?? []).filter(phone => !on.some(item => item.id === phone.id))} looking={looking} known={Boolean(found)}
        onChoose={phone => { if (stage.count() < limit && !stage.has(phone.id)) stage.add(phone); }} onLook={() => { void read(); }} onHelp={() => onOpenGuide('espelhamento.md')} />}
      {empty && <div className="mirror-ghost" aria-hidden="true"><Smartphone size={40} /><span>A tela do celular aparece aqui</span></div>}
    </section>
    {presenting && <button type="button" className="mirror-leave" onClick={() => setPresenting(false)}>Sair (Esc)</button>}
  </div>;
}
