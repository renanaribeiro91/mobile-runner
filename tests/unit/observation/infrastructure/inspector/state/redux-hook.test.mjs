import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { reduxHookScript } from '../../../../../../src/contexts/observation/infrastructure/inspector/state/redux-hook.mjs';

test('Store mostra a ação real: o envelope PERFORM_ACTION do NgRx é aberto como no Redux DevTools', () => {
  const window = {};
  vm.runInNewContext(reduxHookScript, { window, setTimeout: () => 0 });
  const link = window.__REDUX_DEVTOOLS_EXTENSION__.connect({ name: 'app' });
  link.init({ auth: null });
  link.send({ type: 'PERFORM_ACTION', action: { type: '[Auth] Login Success', user: 'ana' }, timestamp: 1 }, { auth: 'ana' });
  link.send({ type: '[Cart] Add' }, { cart: 1 });
  const types = JSON.parse(JSON.stringify(window.__runnerStore.actions(0))).filter(entry => entry.type === 'ACTION').map(entry => entry.action.type);
  assert.deepEqual(types, ['[Auth] Login Success', '[Cart] Add']);
});

// A webpack page with the @ngrx/store module loaded: State.next carries each new state, ScannedActionsSubject.next the action that made it.
function ngrxPage({ withStore = true } = {}) {
  class Subject { next(value) { this.last = value; } }
  class State extends Subject {}
  class ScannedActionsSubject extends Subject {}
  const modules = { 1: { exports: { unrelated: true } }, ...(withStore ? { 2: { exports: { INIT: '@ngrx/store/init', State, ScannedActionsSubject } } } : {}) };
  const chunks = [];
  chunks.push = ([, , runtime]) => { runtime({ c: modules }); return 1; };
  return { window: { webpackChunkapp: chunks, Symbol }, State, ScannedActionsSubject, state: new State(), scanned: new ScannedActionsSubject() };
}

test('NgRx sem Redux DevTools no app: as ações e o estado depois de cada uma aparecem, sem despachar nada', () => {
  const page = ngrxPage();
  vm.runInNewContext(reduxHookScript, { window: page.window, setTimeout: () => 0, Symbol });
  assert.equal(page.window.__runnerStore.info().seen, false);
  for (const [action, state] of [[{ type: '@ngrx/store/init' }, { cart: 0 }], [{ type: '[Cart] Add', id: 7 }, { cart: 1 }], [{ type: '[Cart] Add', id: 8 }, { cart: 2 }]]) { page.state.next(state); page.scanned.next(action); }
  const info = page.window.__runnerStore.info();
  assert.equal(info.seen, true);
  assert.deepEqual(Object.keys(info.instances), ['ngrx1']);
  const entries = JSON.parse(JSON.stringify(page.window.__runnerStore.actions(0)));
  assert.deepEqual(entries.map(entry => [entry.type, entry.action?.type]), [['INIT', undefined], ['ACTION', '[Cart] Add'], ['ACTION', '[Cart] Add']]);
  assert.deepEqual(JSON.parse(JSON.stringify(page.window.__runnerStore.state(entries[2].n))), { cart: 2 });
  assert.equal(page.state.last.cart, 2);
  assert.equal(page.scanned.last.id, 8);
});

test('página sem NgRx: nada é observado e a procura não quebra', () => {
  const page = ngrxPage({ withStore: false });
  vm.runInNewContext(reduxHookScript, { window: page.window, setTimeout: () => 0, Symbol });
  assert.equal(page.window.__runnerStore.info().seen, false);
  assert.equal(page.window.__runnerStore.info().last, 0);
});

// A production build: @ngrx/store is not findable among webpack's exports, but Angular's root injector holds the Store, reached from the Testability on the page.
function injectorPage() {
  class Behavior {
    constructor(value) { this.value = value; this.observers = []; }
    subscribe(fn) { this.observers.push(fn); fn(this.value); }
    next(value) { this.value = value; for (const fn of this.observers.slice()) fn(value); }
  }
  const actions = new Behavior({ type: '[Home] Loaded' });
  const state = new Behavior({ cart: 0 });
  const store = { actionsObserver: actions, reducerManager: {}, source: state };
  const root = { records: new Map([['other', { value: { unrelated: true } }], ['Store', { value: store }]]), parent: null };
  return { window: { getAllAngularTestabilities: () => [{ _destroyRef: root }], Symbol }, actions, state };
}

test('NgRx em build de produção: o Store vem do injector do Angular, com o estado atual na hora e cada ação com o estado dela', () => {
  const page = injectorPage();
  vm.runInNewContext(reduxHookScript, { window: page.window, setTimeout: () => 0, Symbol });
  assert.equal(page.window.__runnerStore.info().seen, true);
  page.state.next({ cart: 1 });
  page.actions.next({ type: '[Cart] Add', id: 7 });
  page.actions.next({ type: '[Cart] Add', id: 8 });
  page.state.next({ cart: 2 });
  const entries = JSON.parse(JSON.stringify(page.window.__runnerStore.actions(0)));
  assert.deepEqual(entries.map(entry => [entry.type, entry.action?.id]), [['INIT', undefined], ['ACTION', 7], ['ACTION', 8]]);
  const states = entries.map(entry => JSON.parse(JSON.stringify(page.window.__runnerStore.state(entry.n))));
  assert.deepEqual(states, [{ cart: 0 }, { cart: 1 }, { cart: 2 }]);
});
