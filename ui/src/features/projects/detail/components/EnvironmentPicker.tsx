export function EnvironmentPicker({ options, stage, onChange }: { options: { id: string; label: string }[]; stage: string; onChange: (stage: string) => void }) {
  return <div className="field env-picker"><label htmlFor="stage">Ambiente</label>
    <select id="stage" value={stage} onChange={event => onChange(event.target.value)}>
      {!stage && <option value="">Escolha um ambiente</option>}{options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></div>;
}
