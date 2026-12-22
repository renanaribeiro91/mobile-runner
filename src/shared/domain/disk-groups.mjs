// @ts-check
/** What the Runner keeps and can clear, by group. */
export const REMOVABLE_GROUPS = ['sessions', 'artifacts', 'dependencies', 'installerCaches', 'gitCache', 'nodeRuntimes', 'androidSdk', 'androidEmulator', 'jdks', 'iosTools', 'oldVersions', 'sessionRecords', 'evidence', 'workingCopies'];

/** What the person sees and chooses, not the folders: each item gathers core groups. The window and Claude list the same items. */
export const CLEANUP_ITEMS = [
  { id: 'dependencies', name: 'Dependências dos projetos', what: 'Pacotes que os projetos baixaram (npm e Git).', effect: 'A próxima execução de cada projeto baixa tudo de novo e demora mais.', groups: ['dependencies', 'installerCaches', 'gitCache'] },
  { id: 'node', name: 'Versões do Node', what: 'Node baixado para rodar os projetos.', effect: 'Baixado de novo na próxima execução que pedir essa versão.', groups: ['nodeRuntimes'] },
  { id: 'android', name: 'Android', what: 'Android SDK, Java e o emulador que o Runner criou.', effect: 'Para rodar no Android de novo, instale em Ajustes (download de alguns GB). Seus aparelhos e os emuladores que você criou não mudam.', groups: ['androidSdk', 'androidEmulator', 'jdks'] },
  { id: 'iphone', name: 'iPhone', what: 'CocoaPods e o app de controle que o Runner coloca no iPhone e no Simulador.', effect: 'O app de controle é refeito na próxima sessão; o CocoaPods volta pelo botão Instalar CocoaPods, em Ajustes.', groups: ['iosTools'] },
  { id: 'records', name: 'Registros e gravações das sessões', what: 'Logs, recibos, relatórios, evidências e gravações de tela.', effect: 'As sessões encerradas somem da lista de Sessões.', groups: ['sessionRecords', 'evidence'] },
  { id: 'copies', name: 'Cópias do Live Reload', what: 'Cópias dos projetos que o Live Reload usa.', effect: 'A próxima execução com Live Reload usa a pasta do projeto.', groups: ['workingCopies'] },
];

/** What the Runner also cleans by itself and Claude may ask for: copies of stopped sessions, built apps and leftovers of old versions. */
export const OLD_ITEM = { id: 'old', name: 'Apps compilados e restos de versões antigas', what: 'Cópias de sessões paradas, apps compilados e sobras de versões antigas do Runner.', effect: 'Um app compilado é refeito quando a sessão rodar de novo.', groups: ['sessions', 'artifacts', 'oldVersions'] };
