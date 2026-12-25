// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

// UserInfo flags (android.content.pm.UserInfo): the hex value `pm list users` prints.
const FLAG_PRIMARY = 0x1;
const FLAG_MANAGED_PROFILE = 0x20;
const FLAG_DISABLED = 0x40;
const FLAG_QUIET_MODE = 0x80;

/** `pm list users` → one entry per user: `UserInfo{10:Trabalho:1030} running`. */
export function parseAndroidUsers(output) {
  return [...output.matchAll(/UserInfo\{(\d+):(.*?):([0-9a-f]+)\}([^\r\n]*)/gi)].map(([, id, name, hex, state]) => {
    const flags = parseInt(hex, 16);
    return { id: Number(id), name, flags, managed: Boolean(flags & FLAG_MANAGED_PROFILE), primary: Boolean(flags & FLAG_PRIMARY),
      paused: Boolean(flags & (FLAG_QUIET_MODE | FLAG_DISABLED)), running: /\brunning\b/.test(state) };
  });
}

export const ANDROID_USER_CHOICE = /^(work|personal|\d{1,5})$/;

const labels = { work: 'Perfil de trabalho', personal: 'Perfil pessoal' };
export const androidProfileLabel = (kind, id) => labels[kind] ?? `Usuário ${id}`;

/**
 * Picks where the app goes. Without a choice it is the personal profile (user 0), as Android Studio does: the work profile
 * receives the app only when it is chosen; `'work' | 'personal' | <user id>` says where.
 */
export function chooseAndroidUser(users, choice) {
  const work = users.find(user => user.managed);
  const personal = users.find(user => user.primary && !user.managed) ?? users.find(user => user.id === 0);
  const wanted = choice === undefined || choice === null ? 'personal' : String(choice);
  const user = wanted === 'work' ? work : wanted === 'personal' ? personal : users.find(item => item.id === Number(wanted));
  if (!user) throw new RunnerError('ANDROID_PROFILE_NOT_FOUND', { profile: wanted === 'work' || wanted === 'personal' ? wanted : 'user' });
  const kind = user.managed ? 'work' : user === personal ? 'personal' : 'other';
  const profile = { id: user.id, kind, label: androidProfileLabel(kind, user.id), running: user.running, hasWork: Boolean(work) };
  if (user.paused) throw new RunnerError('ANDROID_PROFILE_PAUSED', { profile: kind });
  return profile;
}

/** Profiles a picker can offer: the work profile (when present) and the personal one. */
export function androidProfiles(users) {
  return users.filter(user => user.managed || user.primary).map(user => {
    const kind = user.managed ? 'work' : 'personal';
    return { id: user.id, kind, label: androidProfileLabel(kind, user.id), running: user.running };
  });
}
