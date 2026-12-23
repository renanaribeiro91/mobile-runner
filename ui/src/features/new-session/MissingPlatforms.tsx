const neither = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} nem ${names.at(-1)}`;
/** Platforms missing for the same reason read as one sentence ("não configura Android nem iPhone"), never the same line once per platform. */
export function MissingPlatforms({ items, iosNeedsMac, onHowTo }: { items: { name: string; reason?: string }[]; iosNeedsMac: boolean; onHowTo?: () => void }) {
  if (!items.length && !iosNeedsMac) return null;
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const template = (item.reason ?? `${item.name} não está disponível neste ambiente.`).replace(item.name, '\u0000');
    groups.set(template, [...groups.get(template) ?? [], item.name]);
  }
  const lines = [...groups].map(([template, names]) => template.replace('\u0000', neither(names)));
  return <>
    {lines.map((line, index) => <p className="hint" key={line}>{line}
      {onHowTo && index === lines.length - 1 && <> <button type="button" className="link" onClick={onHowTo}>Como configurar</button></>}</p>)}
    {iosNeedsMac && <p className="hint">O iPhone só está disponível em um Mac.</p>}
  </>;
}
