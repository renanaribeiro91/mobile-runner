import { test } from 'node:test';
import assert from 'node:assert/strict';
import { androidCrashCause } from '../../../../../../src/contexts/devices/infrastructure/android/adb/android.mjs';

const crash = (pid, app, top, cause) => [
  `12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: FATAL EXCEPTION: main`,
  `12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: Process: ${app}, PID: ${pid}`,
  `12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: ${top}`,
  `12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: \tat android.app.ActivityThread.installProvider(ActivityThread.java:7770)`,
  ...(cause ? [`12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: Caused by: ${cause}`, `12-16 07:37:15.743  ${pid}  ${pid} E AndroidRuntime: \tat com.example.Init.build(SourceFile:323)`] : []),
].join('\n');

test('the deepest cause of the app\'s last crash, without the exception package', () => {
  const log = ['--------- beginning of crash',
    crash(100, 'com.example.app', 'java.lang.RuntimeException: old', 'java.lang.IllegalStateException: old cause'),
    crash(200, 'com.other.app', 'java.lang.RuntimeException: other app'),
    crash(300, 'com.example.app', 'java.lang.RuntimeException: Unable to get provider com.example.Init: java.lang.IllegalArgumentException: The accessToken must be 24 characters.', 'java.lang.IllegalArgumentException: The accessToken must be 24 characters.')].join('\n');
  assert.equal(androidCrashCause(log, 'com.example.app'), 'IllegalArgumentException: The accessToken must be 24 characters.');
});

test('without "Caused by" the thrown exception is the cause; another app\'s crash is not', () => {
  assert.equal(androidCrashCause(crash(1, 'com.example.app', 'java.lang.NullPointerException: x is null'), 'com.example.app'), 'NullPointerException: x is null');
  assert.equal(androidCrashCause(crash(1, 'com.other.app', 'java.lang.RuntimeException: no'), 'com.example.app'), undefined);
  assert.equal(androidCrashCause('', 'com.example.app'), undefined);
});
