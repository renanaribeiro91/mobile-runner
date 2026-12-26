import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPageChannel } from '../../../../../../../src/contexts/observation/infrastructure/capture/page/delivery/page-channel.mjs';
import { connectCdp } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/connection/cdp-connection.mjs';

class FakeSocket extends EventEmitter {
  constructor() { super(); this.sent = []; setTimeout(() => this.emit('open'), 0); }
  addEventListener(name, handler, { once } = {}) { this[once ? 'once' : 'on'](name, handler); }
  send(text) { const { id, method } = JSON.parse(text); this.sent.push(method); setTimeout(() => this.emit('message', { data: JSON.stringify({ id, result: { method } }) }), 0); }
  close() { this.emit('close'); }
}

test('vários assinantes veem todo evento; sair da assinatura para só aquele; um que falha não cala os outros', () => {
  const page = createPageChannel(async () => {});
  const a = [], b = [];
  page.subscribe((method, params) => a.push([method, params]));
  const leave = page.subscribe((method) => b.push(method));
  page.subscribe(() => { throw new Error('quebrou'); });
  page.dispatch('Runtime.consoleAPICalled', { x: 1 });
  leave();
  page.dispatch('Network.requestWillBeSent', {});
  assert.deepEqual(a, [['Runtime.consoleAPICalled', { x: 1 }], ['Network.requestWillBeSent', {}]]);
  assert.deepEqual(b, ['Runtime.consoleAPICalled']);
});

test('uma conexão CDP, dois assinantes e comandos dos dois pelo mesmo socket', async () => {
  const socket = new FakeSocket();
  const connection = connectCdp('ws://x', function () { return socket; });
  await connection.opened;
  const collector = [], controller = [];
  connection.page.subscribe(method => collector.push(method));
  connection.page.subscribe(method => controller.push(method));
  assert.deepEqual(await connection.page.command('Network.enable'), { method: 'Network.enable' });
  assert.deepEqual(await connection.page.command('Runtime.callFunctionOn'), { method: 'Runtime.callFunctionOn' });
  socket.emit('message', { data: JSON.stringify({ method: 'Runtime.executionContextsCleared', params: {} }) });
  assert.deepEqual(socket.sent, ['Network.enable', 'Runtime.callFunctionOn']);
  assert.deepEqual([collector, controller], [['Runtime.executionContextsCleared'], ['Runtime.executionContextsCleared']]);
});

test('o comando pedido depois que a conexão caiu falha, em vez de esperar uma resposta que não vem', async () => {
  const socket = new FakeSocket();
  socket.send = () => {};
  const connection = connectCdp('ws://x', function () { return socket; });
  await connection.opened;
  socket.close();
  await connection.closed;
  await assert.rejects(Promise.race([connection.page.command('Network.enable'), new Promise(resolve => setTimeout(resolve, 1000, 'sem resposta').unref())]), /CDP_DISCONNECTED/);
});
