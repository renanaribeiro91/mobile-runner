import { readFile, open } from 'node:fs/promises';
import path from 'node:path';
import { dataDirOf, comandoDe, pluginRoot, isMain, projetoDe, workDirOf } from './shared/lib.mjs';
import { line, runnerEstado } from './shared/runner-socket.mjs';
import { ativo, carregar, resumo } from './state.mjs';
import { decidir } from './shared/regua.mjs';

const TAIL_BYTES = 256 * 1024;
const AVISO = { fechado: 'fechado (chame runner_status, que abre o Runner, e tente de novo; só peça à pessoa se ainda não abrir)', lento: 'não respondeu a tempo (chame runner_status e tente de novo)' };

export async function contextoDeInicio({ cwd, dataDir = dataDirOf(), agente, aberto = runnerEstado }) {
  const texto = agente ?? await readFile(path.join(pluginRoot, 'agents', 'runner-copiloto.md'), 'utf8');
  const estado = await carregar(workDirOf(dataDir, cwd));
  const plano = ativo(estado) ? `Plano ativo:\n${resumo(estado)}` : 'Sem plano ativo.';
  const nucleo = texto.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  return `${nucleo}\n\nComandos: estado = ${comandoDe('state.mjs')} (registrar, provar, status, encerrar); doctor = ${comandoDe('doctor.mjs')}.\n\nEstado agora: Mobile Runner ${AVISO[await aberto(dataDir)] ?? 'aberto'}. ${plano}`;
}

/** The last thing the person wrote, from the end of the session transcript; empty when it cannot be read. */
export async function ultimaMensagemDaPessoa(transcript) {
  if (!transcript) return '';
  let handle;
  try {
    handle = await open(transcript, 'r');
    const { size } = await handle.stat();
    const length = Math.min(size, TAIL_BYTES);
    const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    for (const row of buffer.toString('utf8').split('\n').reverse()) {
      try {
        const message = JSON.parse(row);
        const content = message.type === 'user' ? message.message?.content : null;
        const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter(part => part.type === 'text').map(part => part.text).join(' ') : '';
        if (text.trim()) return text;
      } catch { /* a cut first row or a row of another shape */ }
    }
  } catch { /* no transcript: the person's words stay unknown */ } finally { await handle?.close(); }
  return '';
}

async function lerEntrada() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += chunk;
  try { return JSON.parse(text); } catch { return {}; }
}

export async function main(evento) {
  const entrada = await Promise.race([lerEntrada(), new Promise(resolve => setTimeout(() => resolve({}), 500))]);
  const cwd = projetoDe(entrada.cwd ?? process.cwd());
  if (evento === 'session-start') {
    const additionalContext = await contextoDeInicio({ cwd });
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
  } else if (evento === 'stop') {
    const estado = await carregar(workDirOf(dataDirOf(), cwd));
    if (!ativo(estado)) return;
    const resultado = decidir({ estado, resposta: entrada.last_assistant_message ?? '', pessoa: await ultimaMensagemDaPessoa(entrada.transcript_path), hookAtivo: entrada.stop_hook_active === true, comando: comandoDe('state.mjs') });
    if (resultado.bloquear) process.stdout.write(JSON.stringify({ decision: 'block', reason: resultado.motivo }));
  }
}

if (isMain(import.meta.url)) {
  setTimeout(() => process.exit(0), 1800).unref();
  main(process.argv[2]).catch(() => {
    const aviso = line('não foi possível ler o estado do plano', 'O Claude segue sem a régua de prova; rode o doctor do plugin');
    if (process.argv[2] === 'session-start') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: aviso } }));
    else process.stderr.write(`${aviso}\n`);
  });
}
