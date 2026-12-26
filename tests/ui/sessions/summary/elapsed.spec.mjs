import { test, expect } from '@playwright/test';
import { formatDuration } from '../../../../ui/src/features/sessions/shared/time/model/elapsed.ts';

const second = 1000, minute = 60 * second, hour = 60 * minute, day = 24 * hour;

test('a duração da sessão: segundos, minutos, horas e dias', () => {
  expect(formatDuration(-5000)).toBe('0 s');
  expect(formatDuration(45 * second)).toBe('45 s');
  expect(formatDuration(minute)).toBe('1 min');
  expect(formatDuration(59 * minute)).toBe('59 min');
  expect(formatDuration(hour)).toBe('1 h 0 min');
  expect(formatDuration(2 * hour + 5 * minute)).toBe('2 h 5 min');
  expect(formatDuration(day)).toBe('1 dia');
  expect(formatDuration(13 * day + 5 * hour)).toBe('13 dias');
});
