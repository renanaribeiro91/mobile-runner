import type { SessionActions } from '../../actions/hooks/use-session-actions';

/** What the last action on a session left to say. */
export function SessionListNotes({ notes, verifying, onVerify }: { notes: SessionActions['notes']; verifying: boolean; onVerify: (ids: string[]) => void }) {
  const { live, uncertain } = notes;
  return <>
    {notes.stop && <p role="alert">{notes.stop}</p>}
    {notes.remove && <p role="alert">{notes.remove}</p>}
    {live.length > 0 && <p role="alert" data-testid="remove-live">{live.length > 1 ? `${live.length} sessões continuam em andamento` : '1 sessão continua em andamento'}. Pare a sessão antes de excluir.</p>}
    {uncertain.length > 0 && <p role="alert" data-testid="remove-uncertain">O Runner não conseguiu confirmar que {uncertain.length > 1 ? `${uncertain.length} sessões pararam` : '1 sessão parou'}, então não {uncertain.length > 1 ? 'foram excluídas' : 'foi excluída'}.{' '}
      <button type="button" className="link" disabled={verifying} onClick={() => onVerify(uncertain.map(item => item.id))}>{verifying ? 'Verificando…' : 'Verificar de novo'}</button></p>}
    {notes.artifact && <p role="alert">{notes.artifact}</p>}
    {notes.rerun && <p aria-live="polite" className="notice" data-tone="warn">{notes.rerun}</p>}  </>;
}
