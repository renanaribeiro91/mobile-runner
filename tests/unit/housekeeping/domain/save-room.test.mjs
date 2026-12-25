import test from 'node:test';
import assert from 'node:assert/strict';
import { saveRoomError } from '../../../../src/contexts/housekeeping/domain/save-room.mjs';

const GIB = 1024 ** 3;
test('print e log só falham se não couberem; vídeo exige folga de 5 GB', () => {
  assert.equal(saveRoomError({ free: 3.6 * GIB, bytes: 200 * 1024, video: false }), undefined);
  assert.equal(saveRoomError({ free: 3.6 * GIB, bytes: 0, video: true }), 'DISK_SPACE_CRITICAL');
  assert.equal(saveRoomError({ free: 6 * GIB, bytes: 0, video: true }), undefined);
  assert.equal(saveRoomError({ free: 10 * 1024 ** 2, bytes: 1024, video: false }), 'DISK_FULL');
  assert.equal(saveRoomError({ free: 100 * 1024 ** 2, bytes: 50 * 1024 ** 2, video: false }), 'DISK_FULL');
});
