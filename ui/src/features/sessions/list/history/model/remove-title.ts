export const removeTitle = (sessions: number, installs: number) => sessions && installs ? `Excluir ${sessions + installs} itens?`
  : installs ? (installs > 1 ? `Excluir ${installs} instalações?` : 'Excluir esta instalação?') : sessions > 1 ? `Excluir ${sessions} sessões?` : 'Excluir esta sessão?';
