// Todos os textos de interface usados pelas cenas. Ajuste aqui quando os rótulos do app mudarem.
// Valores string são nomes acessíveis exatos; RegExp servem para nomes com parte variável.
export const labels = {
  nav: { settings: 'Ajustes', projects: 'Projetos', newSession: 'Nova sessão', sessions: 'Sessões' },
  settings: { recheck: 'Verificar de novo' },
  projects: {
    folder: 'Pasta do projeto', pipeline: 'Pipeline', save: 'Salvar', start: 'Comando de início', startCommand: 'npm run start', more: 'Mais ações', share: 'Compartilhar com o time…', typePath: 'Informar o caminho', add: 'Adicionar', draftRegion: 'Conteúdo de .mobile-runner.json', overview: 'Visão geral',
  },
  newSession: {
    project: 'Projeto', stage: 'Ambiente', device: 'Aparelho',
    sourceLocal: 'Minha pasta', platformWeb: 'Navegador', platformAndroid: 'Android',
    start: /^Iniciar/,
  },
  sessions: {
    card: 'session-card', openBrowser: 'Abrir no navegador', share: 'Compartilhar na rede local', stopShare: 'Parar compartilhamento',
    qr: 'QR code do link temporário', liveActive: /Live Reload ativo/, running: /Tela carregada|Em execução/,
  },
  // Legendas curtas (sem emoji) exibidas no overlay.
  captions: {
    s1a: 'Abra Ajustes', s1b: 'O Runner confere as ferramentas deste computador', s1c: 'O que está pronto e o que falta',
    s2a: 'Abra Projetos', s2b: 'Informe a pasta do projeto (campo ocultado)', s2c: 'Adicione o projeto', s2d: 'Em Pipeline, compartilhe com o time: o arquivo gerado é uma sugestão para revisar',
    s3a: 'Abra Nova sessão e escolha o projeto', s3b: 'Onde rodar: Navegador', s3c: 'Inicie a sessão', s3d: 'Acompanhe em Sessões', s3e: 'Sessão pronta: abra no navegador',
    s4a: 'Escolha Android e o aparelho', s4b: 'Inicie a sessão', s4c: 'Acompanhe a execução',
    s5a: 'Código: Minha pasta', s5b: 'Live Reload ativo', s5c: 'Alteração salva no projeto chega ao aparelho',
    s6a: 'Sessão Web em andamento', s6b: 'Compartilhar na rede local: QR temporário', s6c: 'Parar compartilhamento: o QR desaparece',
  },
};
