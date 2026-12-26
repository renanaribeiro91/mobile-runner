export function FormatToggle({ label, raw, set }: { label: string; raw: boolean; set: (raw: boolean) => void }) {
  return <fieldset className="segmented"><legend className="sr-only">{label}</legend>
    <button type="button" className="segment" aria-pressed={!raw} onClick={() => set(false)}>Formatado</button>
    <button type="button" className="segment" aria-pressed={raw} onClick={() => set(true)}>Original</button>
  </fieldset>;
}
