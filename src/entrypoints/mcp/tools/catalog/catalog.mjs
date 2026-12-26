// @ts-check
import { askRunner } from '../../runner-connection/ask-runner.mjs';
import { callTool } from '../../server/calls/call-tool.mjs';
import { hints, string } from '../../server/kit/tool-kit.mjs';
import { CONFIRM } from '../../server/kit/tool-kit.constants.mjs';
import { controlTools } from '../devices/control.tools.mjs';
import { devicesTools } from '../devices/devices.tools.mjs';
import { evidenceTools } from '../sessions/evidence.tools.mjs';
import { inspectorTools } from '../sessions/inspector.tools.mjs';
import { installsTools } from '../machine/installs.tools.mjs';
import { logsTools } from '../sessions/logs.tools.mjs';
import { machineTools } from '../machine/machine.tools.mjs';
import { projectsTools } from '../projects/projects.tools.mjs';
import { runnerTools } from '../machine/runner.tools.mjs';
import { sessionsTools } from '../sessions/sessions.tools.mjs';

/** The one tool that calls the others. @type {import('./tool.d.mts').ToolDefinition} */
const askTool = { name: 'runner_ask', annotations: hints('Pedir ao Runner', false, true, false), description: 'Entrada única: diga o pedido da pessoa nas palavras dela, em português ou inglês, e o Runner escolhe a ferramenta certa e executa ("quanto espaço o runner ocupa", "limpa o espaço dos apps antigos", "para a sessão da loja", "mostra os erros de rede", "toca em Entrar", "deixa sem internet", "roda a loja no android com pagamentos ligado", "atualiza o runner", "cadastra o projeto da pasta ~/x", "a porta 4200 está ocupada, libera"). Diz o que entendeu. Se faltar algo ou houver mais de uma possibilidade, responde com a pergunta e as opções reais (sessões, projetos, aparelhos, categorias de limpeza), sem erro: responda chamando runner_ask de novo só com a resposta. O que apaga dados ou muda a máquina só acontece depois do sim da pessoa na janela do Runner: repita o mesmo pedido com confirm igual ao código recebido.',
    inputSchema: { type: 'object', properties: { say: string('O pedido, como a pessoa disse, ou a resposta à pergunta anterior.'), confirm: string(CONFIRM) }, required: ['say'], additionalProperties: false },
    async run(args, call, version, connection) { return askRunner(args, call, { invoke: (name, given) => callTool(findTool(name), given, call, version, connection), toolOf: findTool, connection }); } };

/** @type {import('./tool.d.mts').ToolDefinition[]} */
const definitions = [askTool, ...projectsTools, ...machineTools, ...devicesTools, ...sessionsTools, ...installsTools, ...logsTools, ...inspectorTools, ...controlTools, ...evidenceTools, ...runnerTools];

export const findTool = (/** @type {string} */ name) => tools.find(entry => entry.name === name);
/** Every tool also reads `say`: the person's words fill the fields the call leaves empty, in the same vocabulary `runner_ask` routes by. */
const sayField = string('O pedido nas palavras da pessoa, em português ou inglês, informal e sem acento ("limpa o espaço dos apps antigos", "toca em Entrar"): o que dá para entender dela preenche os campos que faltam e a resposta diz o que foi entendido; os campos preenchidos valem por cima.');
export const tools = definitions.map(tool => 'say' in tool.inputSchema.properties ? tool : { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, say: sayField } } });
