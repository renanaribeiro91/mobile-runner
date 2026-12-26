/** The Live Reload seal: waiting until the device asks this Mac for its first screen, then connected for good. A device that is quiet is just an app in use, not one that stopped. */
export function LiveBadge({ requests, tested }: { requests?: number; tested?: boolean }) {
  const state = requests === undefined ? '' : requests ? 'connected' : 'waiting';
  const text = `${tested ? 'Branch no Runner' : 'Live Reload'}${{ '': '', waiting: ' · aguardando', connected: ' · conectado' }[state]}`;
  const title = { '': undefined, waiting: 'Aguardando o aparelho pedir a primeira tela', connected: 'O aparelho carregou o app a partir deste computador' }[state];
  return <span className="badge" title={title} data-tone={state === 'waiting' ? 'warn' : state === 'connected' ? 'ok' : undefined} data-testid="session-live">{text}</span>;
}
