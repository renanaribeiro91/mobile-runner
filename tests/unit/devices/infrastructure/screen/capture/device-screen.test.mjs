import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { androidInputText } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-input.mjs';
import { isBlankPng } from '../../../../../../src/contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { parseWmSize } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { codecFromSps, createAnnexBParser } from '../../../../../../ui/src/features/live-screen/stream/model/annexb.ts';

const nal = (type, ...body) => [0, 0, 0, 1, type, ...body];

test('parser agrupa SPS/PPS com o IDR, emite P-frames e libera o último quadro no flush', () => {
  const units = []; const codecs = [];
  const parser = createAnnexBParser(unit => units.push(unit), codec => codecs.push(codec));
  const stream = Uint8Array.from([...nal(0x67, 0x42, 0xc0, 0x29, 9), ...nal(0x68, 1), ...nal(0x65, 2, 2), ...nal(0x41, 3), ...nal(0x41, 4)]);
  // Arbitrary chunk boundaries, including inside a start code.
  for (const [from, to] of [[0, 7], [7, 15], [15, 27], [27, stream.length]]) parser.push(stream.subarray(from, to));
  assert.deepEqual(codecs, ['avc1.42c029']);
  assert.equal(units.length, 2);
  assert.equal(units[0].key, true);
  assert.deepEqual([...units[0].data], [...nal(0x67, 0x42, 0xc0, 0x29, 9), ...nal(0x68, 1), ...nal(0x65, 2, 2)]);
  assert.deepEqual([...units[1].data], nal(0x41, 3));
  parser.flush();
  assert.deepEqual([...units[2].data], nal(0x41, 4));
});

test('codecFromSps ignora NAL que não é SPS', () => {
  assert.equal(codecFromSps(Uint8Array.from(nal(0x65, 1, 2, 3))), null);
  assert.equal(codecFromSps(Uint8Array.from([0, 0, 1, 0x67, 0x64, 0x00, 0x1f])), 'avc1.64001f');
});

test('wm size prefere o override, que é o que o input usa', () => {
  assert.deepEqual(parseWmSize('Physical size: 1080x2400\n'), { width: 1080, height: 2400 });
  assert.deepEqual(parseWmSize('Physical size: 1080x2400\nOverride size: 720x1600\n'), { width: 720, height: 1600 });
  assert.throws(() => parseWmSize('error: no devices'), { code: 'SCREENSHOT_FAILED' });
});

test('texto digitado é escapado para o shell do aparelho', () => {
  assert.equal(androidInputText('a b'), 'a%sb');
  assert.equal(androidInputText("x'y&z;$"), String.raw`x\'y\&z\;\$`);
  assert.equal(androidInputText('user@mail.com'), 'user@mail.com');
});

test('device.input saiu; device.powerOff e recording.save recusam entrada fora do contrato', async () => {
  const { validators, controlValidators } = await import('../../../../../../electron/ipc/validation/ipc-schemas.mjs');
  const sessionId = '0ebb72e5-0000-4000-8000-000000000000';
  assert.equal(validators['device.input'], undefined);
  assert.equal(validators['device.powerOff']({ sessionId }), true);
  // Coming back to the window or Reconectar asks for the screen again with retry: refused, the screen showed "argumentos inválidos".
  assert.equal(validators['device.stream']({ sessionId, action: 'start', retry: true }), true);
  assert.equal(validators['device.stream']({ sessionId, action: 'start', retry: 'sim' }), false);
  assert.equal(validators['device.powerOff']({ sessionId, x: 1 }), false);
  assert.equal(controlValidators['device.act']({ sessionId, action: 'tap', at: { x: 10, y: 20 }, check: false }), true);
  assert.equal(controlValidators['device.act']({ sessionId, action: 'swipe', at: { x: 1, y: 2 }, to: { x: 3, y: 4 }, durationMs: 200 }), true);
  assert.equal(controlValidators['device.act']({ sessionId, action: 'tap', at: { x: -1, y: 20 } }), false);
  assert.equal(controlValidators['device.act']({ sessionId, action: 'shell', command: 'rm' }), false);
  const id = '1ebb72e5-0000-4000-8000-000000000000';
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'mp4', bytes: new Uint8Array(4) }), true);
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'exe', bytes: new Uint8Array(4) }), false);
  assert.equal(validators['recording.append']({ sessionId: '../x', id, extension: 'mp4', bytes: new Uint8Array(4) }), false);
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'mp4', bytes: 'AAAA' }), false);
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'mp4', bytes: new Uint8Array(2 ** 24 + 1) }), false);
  assert.equal(validators['recording.save']({ sessionId, id, extension: 'webm' }), true);
  assert.equal(validators['recording.save']({ sessionId, id, extension: 'webm', bytes: new Uint8Array(4) }), false);
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'png', name: 'app-feat-captura', bytes: new Uint8Array(4) }), true);
  assert.equal(validators['recording.save']({ sessionId, id, extension: 'md', name: 'app-logs' }), true);
  assert.equal(validators['recording.append']({ sessionId, id, extension: 'md', other: 1, bytes: new Uint8Array(4) }), false);
  assert.equal(validators['device.touch']({ sessionId, phase: 'move', x: 10, y: 20 }), true);
  for (const bad of [{ phase: 'drag' }, { x: -1 }, { y: 20001 }, { x: 1.5 }, { extra: 1 }]) assert.equal(validators['device.touch']({ sessionId, phase: 'down', x: 1, y: 2, ...bad }), false);
  assert.equal(validators['device.touch']({ sessionId, phase: 'down', x: 1 }), false);
  assert.equal(validators['recording.check']({ sessionId }), true);
  assert.equal(validators['recording.check']({ sessionId, bytes: new Uint8Array(4) }), false);
  assert.match(await readFile(new URL('../../../../../../electron/ipc/channels/ipc-channels.mjs', import.meta.url), 'utf8'), /'device\.stream', 'device\.act', 'device\.touch', 'device\.powerOff', 'recording\.check', 'recording\.append', 'recording\.save'/);
});

test('quadro do Simulator em uma cor só conta como em branco; tela desenhada não', () => {
  const png = size => { const buffer = Buffer.alloc(size); buffer.writeUInt32BE(1170, 16); buffer.writeUInt32BE(2532, 20); return buffer; };
  assert.equal(isBlankPng(png(8_000)), true);
  assert.equal(isBlankPng(png(120_000)), false);
});
