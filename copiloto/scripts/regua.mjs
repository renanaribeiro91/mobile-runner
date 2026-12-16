import { ativo, semProva } from './state.mjs';

const CONCLUSAO = /\b(pronto|prontos|conclu[ií]d[oa]s?|finalizad[oa]s?|terminei|resolvid[oa]s?|corrigid[oa]s?|tudo certo|done|completed?|finished|fixed|all set)\b/i;
const ENCERRAR = /\b(encerr\w*|pode parar|para por aqui|deixa assim|cancel\w*|stop here|wrap up)\b/i;

/**
 * The proof ruler (AD-5): blocks only with an active plan, when the answer claims completion and a criterion has no proof.
 * `pessoa` is what the person last wrote; asking to stop lifts the block.
 */
export function decidir({ estado, resposta = '', pessoa = '', hookAtivo = false, comando = 'state.mjs' }) {
  if (hookAtivo || !ativo(estado) || ENCERRAR.test(pessoa) || !CONCLUSAO.test(resposta)) return { bloquear: false };
  const faltando = semProva(estado);
  if (!faltando.length) return { bloquear: false };
  const lista = faltando.slice(0, 3).map(criterio => `${criterio.id} ("${criterio.texto}")`).join('; ');
  return { bloquear: true, motivo: `Runner Copiloto: a resposta diz que está pronto, mas falta prova para ${lista}${faltando.length > 3 ? ` e mais ${faltando.length - 3}` : ''}. Rode o fluxo no Runner e grave a prova com "${comando} provar <critério> --sessao <id> --tipo <captura|log|requisição|store> --id <id>", ou diga com clareza o que não foi verificado.` };
}
