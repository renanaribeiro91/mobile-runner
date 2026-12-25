import { Download, ExternalLink, LoaderCircle, Play } from 'lucide-react';
import { iconSize } from '../../../shared/components/icons';

export type StartState = 'starting' | 'checking' | 'installing' | 'install' | 'install-again' | 'open' | 'start';
const LOOKS: Record<StartState, { label: string; icon?: typeof Play }> = {
  starting: { label: 'Iniciando…' }, checking: { label: 'Verificando…' }, installing: { label: 'Instalando…' },
  install: { label: 'Instalar no aparelho', icon: Download }, 'install-again': { label: 'Instalar de novo', icon: Download },
  open: { label: 'Abrir a sessão em andamento', icon: ExternalLink }, start: { label: 'Iniciar sessão', icon: Play },
};

/** The one button of the screen: it says what pressing it does now, or what is being done. */
export function StartButton({ state, busy, disabled, onPress }: { state: StartState; busy: boolean; disabled: boolean; onPress: () => void }) {
  const { label, icon: Icon } = LOOKS[state];
  return <button className="primary" type="button" onClick={onPress} disabled={disabled} aria-busy={busy}>
    {Icon ? <Icon size={iconSize.md} aria-hidden="true" /> : <LoaderCircle size={16} className="spin" aria-hidden="true" />}{label}</button>;
}
