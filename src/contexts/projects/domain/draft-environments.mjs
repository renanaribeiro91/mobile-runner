const START_SCRIPTS = ['start:local', 'runner:start', 'start', 'serve', 'dev'];
const RESERVED_IDS = ['web', 'android', 'ios', 'default'];
const MAX_ENVIRONMENTS = 32;
const MAX_NAME = 60;

export const environmentId = name => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 31) || null;

function webRun(scripts, notes) {
  const start = START_SCRIPTS.find(name => Object.hasOwn(scripts, name));
  if (!start) { notes.push('O package.json não tem script de início: crie um (start, serve ou dev) e escolha-o em cada ambiente.'); return null; }
  const port = Number(/(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/.exec(scripts[start] ?? '')?.[1]);
  if (port >= 1024 && port <= 65535) return { scripts: [start], port };
  notes.push('Se o script de início usa uma porta fixa, declare "port"; para o Runner escolher a porta, passe ${PORT} em "args".');
  return { scripts: [start] };
}

/** How each environment runs, on every platform the project has. */
function platformRuns(app, scripts, notes) {
  const web = webRun(scripts, notes);
  const native = platform => app.capabilities?.[platform] === 'STRUCTURE_VERIFIED' && Object.hasOwn(scripts, 'build') ? { scripts: ['build'] } : null;
  const android = native('android'), ios = native('ios');
  if (android || ios) notes.push('Os ambientes nativos rodam o script "build" antes do build do Runner: troque pelo script de cada ambiente, se houver.');
  return { ...(web ? { web } : {}), ...(android ? { android } : {}), ...(ios ? { ios } : {}) };
}

/** The environments to suggest: exact Android flavors when there are any, else the app's own Angular configurations. */
export function draftEnvironments(app, scripts, notes) {
  const runs = platformRuns(app, scripts, notes), environments = {};
  const flavors = (app.native?.android?.flavors ?? []).map(flavor => flavor.name ?? flavor);
  for (const name of flavors.length ? flavors : app.angularConfigurations ?? []) {
    const id = environmentId(name);
    if (!id || RESERVED_IDS.includes(id) || environments[id]) continue;
    if (Object.keys(environments).length >= MAX_ENVIRONMENTS) { notes.push(`Há mais de ${MAX_ENVIRONMENTS} ambientes possíveis: só os ${MAX_ENVIRONMENTS} primeiros foram incluídos.`); break; }
    environments[id] = { name: name.slice(0, MAX_NAME), ...runs };
  }
  if (!Object.keys(environments).length) { environments.dev = { name: 'Desenvolvimento', ...runs }; notes.push('Nenhum ambiente encontrado: revise "environments".'); }
  if (environments.ci) notes.push('O ambiente "ci" veio das configurações do Angular; remova-o se não for um ambiente que se roda no Runner.');
  return environments;
}
