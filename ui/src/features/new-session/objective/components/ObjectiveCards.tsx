import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import { objectives } from '../model/objectives';
import type { Objective } from '../../choice/types/session-choice.types';

export function ObjectiveCards({ value, onChange, installDisabled }: { value: Objective; onChange(value: Objective): void; installDisabled: boolean }) {
  return <div className="ns-cards" role="radiogroup" aria-labelledby="new-session-objective">
    {objectives.map(({ value: id, label, note, facts, icon: Icon }) => {
      const disabled = id === 'install' && installDisabled;
      return <label key={id} className="ns-card" data-checked={value === id} data-disabled={disabled || undefined}>
        <input type="radio" name="new-session-objective" value={id} checked={value === id} disabled={disabled} aria-labelledby={`ns-card-${id}`} aria-describedby={`ns-card-${id}-note`} onChange={() => onChange(id)} />
        <Icon size={iconSize.lg} aria-hidden="true" />
        <span className="ns-card-text"><span id={`ns-card-${id}`} className="ns-card-title">{label}</span>
          <span id={`ns-card-${id}-note`} className="ns-card-note">{disabled ? (hostIsMac ? 'Escolha Android ou iPhone para instalar um app pronto.' : 'Escolha Android para instalar um app pronto.') : <>{note} <span className="ns-card-facts">{facts}</span></>}</span></span>
      </label>;
    })}
  </div>;
}
