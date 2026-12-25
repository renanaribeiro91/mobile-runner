/** One list for both directions of "Parar também": the apps that use the session and the projects it uses. Nothing starts checked unless the caller says so. */
export type StopAlsoItem = { id: string; text: string; note?: string };

/** The confirm button says what it will stop: the session alone, or how many together. */
export const stopLabel = (label: string, count: number) => count > 1 ? `Parar ${count} sessões` : `Parar ${label}`;

export function StopAlso({ legend, items, checked, onToggle, testId }: { legend: string; items: StopAlsoItem[]; checked: ReadonlySet<string>; onToggle: (id: string, on: boolean) => void; testId: string }) {
  if (!items.length) return null;
  return <fieldset className="stop-also" data-testid={testId}><legend>{legend}</legend>
    <div className="stop-also-list">{items.map(item => <label key={item.id} className="check-line"><input type="checkbox" checked={checked.has(item.id)} onChange={event => onToggle(item.id, event.target.checked)} />
      <span>{item.text}{item.note && <span className="hint"> {item.note}</span>}</span></label>)}</div>
  </fieldset>;
}
