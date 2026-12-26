import type { CatalogEntry } from '../types/agent-catalog.types';

/** Keyed by the plugin's folder name; a test keeps the keys equal to `copiloto/agents/*.md` and `copiloto/skills/*`. */
export const copilotoAgents: Record<string, CatalogEntry> = {
  'runner-copiloto': { title: 'Agente Runner Copiloto', text: 'Conduz o trabalho do dia a dia: entende o pedido, usa a habilidade certa e mostra a prova (print, log ou requisição).' },
};

export const copilotoSkills: Record<string, CatalogEntry> = {
  operar: { title: 'Operar o app', text: 'Roda o app, entra na sessão, vai até uma tela, toca e digita por você.' },
  investigar: { title: 'Investigar um defeito', text: 'Reproduz o erro no app rodando e acha a causa pela tela, logs e rede.' },
  validar: { title: 'Validar um fluxo', text: 'Percorre um fluxo inteiro, como login ou compra, e confere cada resultado.' },
  depurar: { title: 'Depurar por dentro', text: 'Pausa o código e olha elementos, armazenamento, Store, rede e desempenho.' },
  'corrigir-codigo': { title: 'Corrigir o código', text: 'Muda o código do app quando você pede e prova a correção rodando.' },
  'executar-spec': { title: 'Cumprir uma spec', text: 'Segue sua spec ou seus critérios de aceite, um por um, com prova de cada.' },
  evidencias: { title: 'Montar as evidências', text: 'Junta prints, logs e requisições num pacote pronto para o ticket.' },
};
