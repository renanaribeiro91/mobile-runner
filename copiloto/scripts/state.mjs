import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { line } from './shared/runner-socket.mjs';
import { dataDirOf, workDirOf, projetoDe, isMain } from './shared/lib.mjs';
import { TIPOS, verificar } from './evidence.mjs';

const FILE = 'plano.json';

export const statePath = work => path.join(work, FILE);

export async function carregar(work) {
  try { return JSON.parse(await readFile(statePath(work), 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

/** Temp file in the same folder, then rename: a reader never sees half a plan. */
async function gravar(work, estado) {
  await mkdir(work, { recursive: true, mode: 0o700 });
  const temporary = path.join(work, `.${FILE}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify({ ...estado, atualizadoEm: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, statePath(work));
  } finally { await rm(temporary, { force: true }); }
}

export const ativo = estado => Boolean(estado && !estado.encerradoEm && estado.criterios?.length);

/** Criteria with no proof yet. */
export const semProva = estado => (estado?.criterios ?? []).filter(criterio => !criterio.provas.length);

export async function registrar(work, { plano, criterios }) {
  if (!plano?.trim() || !criterios?.length) throw new Error(line('um plano precisa de um nome e de pelo menos um critério de aceite', 'Informe --plano e --criterio'));
  const atual = await carregar(work);
  const novos = (existentes = []) => criterios.map((texto, index) => ({ id: `c${existentes.length + index + 1}`, texto: String(texto).trim(), provas: [] }));
  if (ativo(atual)) {
    if (atual.plano !== plano.trim() || atual.criterios.some(criterio => criterio.provas.length)) throw new Error(line('já existe um plano ativo nesta pasta', 'Encerre-o com "encerrar" antes de registrar outro'));
    const somado = { ...atual, criterios: [...atual.criterios, ...novos(atual.criterios)] };
    await gravar(work, somado);
    return somado;
  }
  const estado = { plano: plano.trim(), criterios: novos() };
  await gravar(work, estado);
  return estado;
}

export async function anexarProva(work, criterioId, prova, { dataDir, confirmar = verificar } = {}) {
  const estado = await carregar(work);
  if (!ativo(estado)) throw new Error(line('não há plano ativo nesta pasta', 'Registre os critérios antes de anexar provas'));
  if (!criterioId) throw new Error(line('falta informar o critério', 'Informe o critério (c1, c2…)'));
  const criterio = estado.criterios.find(item => item.id === criterioId);
  if (!criterio) throw new Error(line(`o critério ${criterioId} não existe`, `Use um destes: ${estado.criterios.map(item => item.id).join(', ')}`));
  const resultado = await confirmar({ dataDir, ...prova });
  if (!resultado.ok) throw new Error(resultado.motivo);
  if (!criterio.provas.some(item => item.sessao === resultado.prova.sessao && item.tipo === resultado.prova.tipo && item.id === resultado.prova.id)) criterio.provas.push(resultado.prova);
  await gravar(work, estado);
  return estado;
}

export async function encerrar(work) {
  const estado = await carregar(work);
  if (!estado) return null;
  const encerrado = { ...estado, encerradoEm: new Date().toISOString() };
  await gravar(work, encerrado);
  return encerrado;
}

export function resumo(estado) {
  if (!ativo(estado)) return 'Sem plano ativo nesta pasta.';
  return [`Plano: ${estado.plano}`, ...estado.criterios.map(criterio => `${criterio.provas.length ? 'ok ' : 'FALTA'} ${criterio.id}: ${criterio.texto} (${criterio.provas.length} prova(s))`)].join('\n');
}

function opcoes(argv) {
  const dados = { criterio: [], posicional: [] };
  for (let at = 0; at < argv.length; at++) {
    if (!argv[at].startsWith('--')) { dados.posicional.push(argv[at]); continue; }
    const nome = argv[at].slice(2);
    const valor = argv[++at];
    if (nome === 'criterio') dados.criterio.push(valor); else dados[nome] = valor;
  }
  return dados;
}

export async function main(argv, { cwd = process.cwd(), dataDir = dataDirOf(), out = text => console.log(text), env = process.env } = {}) {
  const [comando, ...resto] = argv;
  const work = workDirOf(dataDir, projetoDe(cwd, env));
  const dados = opcoes(resto);
  if (comando === 'registrar') {
    const estado = await registrar(work, { plano: dados.plano, criterios: dados.criterio });
    out(`Plano registrado.\n${resumo(estado)}`);
  } else if (comando === 'provar') {
    const estado = await anexarProva(work, dados.posicional[0], { sessao: dados.sessao, tipo: dados.tipo, id: dados.id }, { dataDir });
    out(`Prova confirmada no Runner e gravada.\n${resumo(estado)}`);
  } else if (comando === 'status') out(resumo(await carregar(work)));
  else if (comando === 'encerrar') out(await encerrar(work) ? 'Plano encerrado.' : 'Sem plano ativo nesta pasta.');
  else throw new Error(line('comando desconhecido', `Use registrar, provar, status ou encerrar (tipos de prova: ${TIPOS.join(', ')})`));
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message.startsWith('Runner Copiloto:') ? error.message : line('não foi possível ler ou gravar o plano', 'Confira a pasta de dados do Runner e tente de novo')); process.exitCode = 1; });
}
