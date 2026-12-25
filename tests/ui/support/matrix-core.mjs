const manifest = { id: 'app', kind: 'app', displayName: 'app', stages: { dsv: {}, prd: {} }, variants: [], platforms: { web: {}, android: {}, ios: {} } };
const contract = { schemaVersion: 3, environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['start'] }, android: { scripts: ['build'] }, ios: { scripts: ['build'] } } }, variables: [{ name: 'API_URL' }] };
const answers = {
  'catalog.list': [{ id: 'app', checkoutPath: '/projeto/app', manifest }],
  'git.branches': { current: { name: 'main', subject: 's', committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [], tags: [] },
  'contract.read': { repositoryId: 'app', file: '.mobile-runner.json', version: { mode: 'local', branch: 'main', sha: 'a' }, folderBranch: 'main', editable: true, present: true, contract, scripts: ['start', 'build'] },
  'doctor.run': { prerequisites: [
    { id: 'git', status: 'ok', message: 'Git pronto.' },
    { id: 'xcode', status: 'blocked', message: 'O Xcode não está instalado.' },
    { id: 'cocoapods', status: 'blocked', message: 'O CocoaPods não está instalado.' },
    { id: 'simctl', status: 'blocked', message: 'O Simulador do iPhone não está disponível.' }] },
  'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'session.list': [], 'secrets.status': { keys: ['API_URL'] },
  'session.plan': { items: [{ id: 'node', status: 'ok' }] }, 'session.options': { stages: manifest.stages, platforms: manifest.platforms, variants: [] }, 'session.linkable': [],
};
process.parentPort.on('message', ({ data: { id, channel } }) => {
  if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
  process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
});
