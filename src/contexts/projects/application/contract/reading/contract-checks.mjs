import { contractVariableNames } from '../../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { escapePointer } from '../../../domain/contract/contract-problems.mjs';
import { configuredCells, variableCells } from '../../../domain/run/project-run.mjs';
import { RUNNER_ARGUMENT_VARIABLES, SYSTEM_VARIABLES } from './project-contract.constants.mjs';
import { PLATFORMS } from '../../../../../shared/domain/devices/platforms.constants.mjs';

/** Why a project may not define this variable name, or null when it may. */
export const reservedProblem = name => name.startsWith('MR_') ? 'o Runner já fornece esta variável'
  : name.startsWith('CI_') ? 'começa com CI_, prefixo que o Runner reserva para as variáveis de build que ele entrega'
  : SYSTEM_VARIABLES.has(name) ? 'é uma variável do sistema, que o Runner não deixa o projeto redefinir' : null;

const declared = (ids, id) => Object.hasOwn(ids ?? {}, id);

/** Every platform entry of the contract with its JSON pointer: [pointer, platform, entry]. */
const platformEntries = document => [
  ...Object.entries(document.environments).flatMap(([environment, body]) => PLATFORMS.filter(platform => body[platform]).map(platform => [`/environments/${escapePointer(environment)}/${platform}`, platform, body[platform]])),
  ...Object.entries(document.variants ?? {}).flatMap(([variant, body]) => Object.entries(body.environments).flatMap(([environment, platforms]) =>
    PLATFORMS.filter(platform => platforms[platform]).map(platform => [`/variants/${escapePointer(variant)}/environments/${escapePointer(environment)}/${platform}`, platform, platforms[platform]]))),
];

/** With variants, the platforms live in them, and each one uses only declared environments. */
export function checkVariants(document, invalid) {
  if (!document.variants) return;
  for (const [environment, body] of Object.entries(document.environments)) {
    const platform = PLATFORMS.find(name => body[name]);
    if (platform) throw invalid(`/environments/${escapePointer(environment)}/${platform}`, `"${platform}" está em environments, mas o arquivo tem variants`,
      `Com variantes, declare as plataformas em variants.<variante>.environments.${environment}; em environments fica só name.`);
  }
  for (const [variant, body] of Object.entries(document.variants)) {
    const unknown = Object.keys(body.environments).find(id => !declared(document.environments, id));
    if (unknown) throw invalid(`/variants/${escapePointer(variant)}/environments/${escapePointer(unknown)}`, `o ambiente "${unknown}" não está declarado`, 'Declare-o em environments ou remova esta entrada.');
  }
}

export function checkArguments(document, invalid) {
  for (const [pointer, platform, entry] of platformEntries(document)) {
    for (const [index, arg] of (entry.args ?? []).entries()) {
      const unknown = contractVariableNames([arg]).find(name => !RUNNER_ARGUMENT_VARIABLES.includes(name));
      if (unknown) throw invalid(`${pointer}/args/${index}`, `\${${unknown}} não é uma variável conhecida`, 'Em args só valem ${PORT} e ${HOST}.');
    }
    if (platform !== 'web' && entry.args) throw invalid(`${pointer}/args`, 'args só vale na Web', 'Remova args desta plataforma.');
  }
}

export function checkVariables(document, invalid) {
  const variables = document.variables ?? [];
  for (const [index, variable] of variables.entries()) {
    const reserved = reservedProblem(variable.name);
    if (reserved) throw invalid(`/variables/${index}/name`, `${variable.name} ${reserved}`, 'Escolha outro nome.');
    const unknown = (variable.environments ?? []).find(id => !declared(document.environments, id));
    if (unknown) throw invalid(`/variables/${index}/environments`, `o ambiente "${unknown}" não está declarado`, 'Declare-o em environments ou remova-o da lista.');
    if (variables.findIndex(other => other.name === variable.name) !== index) throw invalid(`/variables/${index}/name`, `${variable.name} aparece mais de uma vez`, 'Declare cada variável uma vez, listando os ambientes dela.');
    if (variable.variants && !document.variants) throw invalid(`/variables/${index}/variants`, 'o arquivo não tem variants', 'Declare variants no arquivo ou remova "variants" desta variável.');
    const unknownVariant = (variable.variants ?? []).find(id => !declared(document.variants, id));
    if (unknownVariant) throw invalid(`/variables/${index}/variants`, `a variante "${unknownVariant}" não está declarada`, 'Declare-a em variants ou remova-a da lista.');
    if ((variable.environments || variable.variants || variable.platforms) && !variableCells(document, variable).length) {
      throw invalid(`/variables/${index}`, 'o escopo desta variável não alcança nenhuma célula configurada',
        'Confira environments, variants e platforms: a variável só vale onde o arquivo configura o ambiente, a variante e a plataforma ao mesmo tempo.');
    }
  }
}

export function checkProvides(document, invalid) {
  if (document.provides && !configuredCells(document).some(cell => cell.platform === 'web')) {
    throw invalid('/provides', 'provides precisa de ao menos uma célula web', 'O endereço é servido pelo servidor web do projeto: configure web em algum ambiente ou remova provides.');
  }
}

export function checkRequires(document, invalid) {
  const requires = document.requires ?? [], variables = document.variables ?? [];
  for (const [index, item] of requires.entries()) {
    const reserved = reservedProblem(item.variable);
    if (reserved) throw invalid(`/requires/${index}/variable`, `${item.variable} ${reserved}`, 'Escolha outro nome.');
    if (requires.findIndex(other => other.name === item.name || other.variable === item.variable) !== index) throw invalid(`/requires/${index}`, 'cada nome e cada variável de requires aparece uma vez', 'Remova o item repetido.');
    if (variables.some(variable => variable.name === item.variable)) throw invalid(`/requires/${index}/variable`, `${item.variable} também está em variables`, 'A variável de requires é preenchida pelo Runner com o endereço do provedor: tire-a de variables.');
  }
}
