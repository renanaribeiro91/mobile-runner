/** "há 2 h": how long ago a commit was made, in the unit people say it. */
export function since(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 60 * 24) return `há ${Math.floor(minutes / 60)} h`;
  if (minutes < 60 * 24 * 30) return `há ${Math.floor(minutes / 60 / 24)} d`;
  return `em ${new Date(iso).toLocaleDateString('pt-BR')}`;
}
