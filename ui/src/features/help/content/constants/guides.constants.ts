import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import type { Group, Page } from '../../center/types/help.types';

const allGroups: Group[] = [
  { title: 'Começar', guides: [
    { file: 'primeiros-passos.md', title: 'Primeiros passos', page: 'new' },
    { file: 'instalar-e-atualizar.md', title: 'Instalar e atualizar', page: 'doctor' },
    { file: 'pre-requisitos.md', title: 'Ferramentas deste computador', page: 'doctor' },
  ] },
  { title: 'Projetos', guides: [
    { file: 'cadastrar-projeto.md', title: 'Cadastrar projeto', page: 'repos' },
    { file: 'o-que-o-runner-faz.md', title: 'O que o Runner faz', page: 'repos' },
    { file: 'como-o-runner-funciona.md', title: 'Como o Runner funciona', page: 'repos' },
    { file: 'arquivo-do-projeto.md', title: 'Configurar o projeto', page: 'repos' },
    { file: 'propriedades-do-arquivo.md', title: 'Propriedades do arquivo', page: 'repos' },
    { file: 'ambientes.md', title: 'Escolher ambiente', page: 'repos' },
    { file: 'projetos-ligados.md', title: 'Projetos ligados', page: 'new' },
    { file: 'exemplos-de-projetos.md', title: 'Exemplos de projetos', page: 'repos' },
  ] },
  { title: 'Rodar', guides: [
    { file: 'navegador.md', title: 'Executar no navegador', page: 'new' },
    { file: 'android.md', title: 'Executar no Android', page: 'new' },
    { file: 'iphone-e-simulator.md', title: 'Executar no iPhone e simulador', page: 'new', macOnly: true },
    { file: 'live-reload.md', title: 'Live Reload e Branch', page: 'new' },
    { file: 'instalar-no-aparelho.md', title: 'Instalar o app no aparelho', page: 'new' },
    { file: 'rede-e-vpn.md', title: 'Rede e VPN', page: 'new' },
  ] },
  { title: 'Acompanhar', guides: [
    { file: 'sessoes-e-aparelhos.md', title: 'Gerenciar sessões', page: 'sessions' },
    { file: 'ver-aparelho-no-runner.md', title: 'Acompanhar o aparelho ao vivo', page: 'sessions' },
    { file: 'espelhamento.md', title: 'Espelhar celulares', page: 'mirror' },
  ] },
  { title: 'Claude', guides: [
    { file: 'claude.md', title: 'Usar com o Claude', page: 'agents' },
    { file: 'claude-ferramentas.md', title: 'O que pedir ao Claude', page: 'agents' },
    { file: 'claude-receitas.md', title: 'Receitas com o Claude', page: 'agents' },
    { file: 'telas-conhecidas.md', title: 'O que o agente lembra do app', page: 'agents' },
    { file: 'copiloto.md', title: 'Habilidades do Copiloto', page: 'agents' },
  ] },
  { title: 'Problemas comuns', guides: [{ file: 'problemas.md', title: 'Resolver problemas', page: 'doctor' }] },
];

/** The guides this computer has a use for, grouped as the help shows them. */
export const groups = allGroups.map(group => ({ ...group, guides: group.guides.filter(guide => hostIsMac || !guide.macOnly) }));

export const guides = groups.flatMap(group => group.guides);
export const pageLabels: Record<Page, string> = { doctor: 'Ajustes', repos: 'Projetos', new: 'Nova sessão', sessions: 'Sessões', mirror: 'Espelhamento', agents: 'Agentes' };
