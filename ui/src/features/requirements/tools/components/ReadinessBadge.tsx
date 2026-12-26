export function ReadinessBadge({ missing }: { missing: number | null }) {
  if (missing === null) return null;
  return <span className="badge" data-tone={missing ? 'danger' : 'ok'}>{missing ? `${missing === 1 ? 'Falta 1 item' : `Faltam ${missing} itens`}` : 'Pronto'}</span>;
}
