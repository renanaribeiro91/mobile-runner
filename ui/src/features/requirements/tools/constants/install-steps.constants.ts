export const steps: Record<string, string> = { download: 'Baixando…', verify: 'Verificando…', extract: 'Instalando…', licenses: 'Aplicando os termos…', packages: 'Instalando…', install: 'Instalando…', emulator: 'Instalando o emulador…', 'system-image': 'Baixando a imagem do sistema…', avd: 'Criando o aparelho virtual…', 'system-installer': 'Instalador do sistema aberto…', done: 'Finalizando…', queued: 'Na fila…', store: 'Baixando na App Store…' };
export const WAIT = 'Conclua na janela que abriu; o Runner confere quando você voltar.';
const inStore = 'Continue na App Store. O andamento aparece aqui quando o download começar.';
export const STORE_WAIT: Record<string, string> = { xcode: inStore, 'xcode-update': inStore };
