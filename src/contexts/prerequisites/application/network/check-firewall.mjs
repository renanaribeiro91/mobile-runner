// @ts-check
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { macFix, macFixes } from '../../domain/prerequisite-fixes.mjs';
import { RULE_OFF } from './check-firewall.constants.mjs';

export function firewallItem({ state, blockAll = '', apps = '', execPath }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: macFix('firewall') });
  if (/State = 0|disabled/i.test(state)) return item('ok', 'Firewall do macOS desligado: ele não impede os aparelhos de chegar ao Runner.');
  if (!state) return item('warn', 'Não foi possível ler o estado do firewall do macOS.');
  if (/enabled/i.test(blockAll)) return item('warn', 'O firewall do macOS bloqueia todas as conexões de entrada: desligue "Bloquear todas as conexões de entrada" em Ajustes do Sistema > Rede > Firewall > Opções para o iPhone e o QR funcionarem.');
  const bundle = /^(.*?\.app)\//.exec(execPath)?.[1];
  const states = [...apps.matchAll(/^\d+ : (.+?)\s*\n\s*\((Allow|Block) incoming connections\)/gm)]
    .filter(([, file]) => bundle && (file === bundle || file.startsWith(`${bundle}/`))).map(([, , rule]) => rule);
  if (states.includes('Allow')) return item('ok', 'Firewall do macOS ligado e o Mobile Runner já aceita conexões dos aparelhos.');
  if (states.includes('Block')) return item('warn', 'O firewall do macOS bloqueia o Mobile Runner: libere em Ajustes do Sistema > Rede > Firewall > Opções para o iPhone e o QR funcionarem.');
  // Nothing is wrong yet: the system asks by itself, and only a refusal is a warning.
  return item('ok', 'Na primeira vez que um iPhone ou outro aparelho abrir o app pelo Runner, o macOS pode perguntar se o Mobile Runner pode receber conexões: clique em Permitir.');
}

export async function macFirewall() {
  const tool = '/usr/libexec/ApplicationFirewall/socketfilterfw';
  const read = args => exec(tool, args, { timeout: 5000 }).then(result => result.stdout, () => '');
  const [state, blockAll, apps] = await Promise.all([read(['--getglobalstate']), read(['--getblockall']), read(['--listapps'])]);
  return firewallItem({ state, blockAll, apps, execPath: process.execPath });
}

const firewallFix = { darwin: macFixes.firewall, win32: 'Na primeira vez que um aparelho abrir o app pelo Runner, o Windows pode perguntar se o Mobile Runner pode receber conexões: clique em Permitir. Se já negou, libere em Segurança do Windows > Firewall e proteção de rede > Permitir um aplicativo pelo firewall.', linux: 'Libere a porta do app para a rede local no firewall (por exemplo, ufw allow from 192.168.0.0/16 ou uma zona do firewalld).' };

/** Windows: a rule that allows the Runner is read from netsh; output is translated by Windows, so only the program path and the verbs Allow/Block in either language are matched. */
export function windowsFirewallItem({ state, rules = '', execPath }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: firewallFix });
  if (!state.trim()) return item('warn', 'Não foi possível ler o estado do firewall do Windows.');
  if (/\b(?:OFF|DESATIVAR|DESATIVAD[OA]|DESLIGAD[OA]|DISABLED)\b/i.test(state)) return item('ok', 'Firewall do Windows desligado: ele não impede os aparelhos de chegar ao Runner.');
  const own = rules.split(/\r?\n\s*\r?\n/).filter(block => block.toLowerCase().includes(execPath.toLowerCase()) && !RULE_OFF.test(block)).map(block => /\b(?:Allow|Permitir)\b/i.test(block) ? 'allow' : /\b(?:Block|Bloquear)\b/i.test(block) ? 'block' : '');
  // On Windows a rule that blocks wins over one that allows.
  if (own.includes('block')) return item('warn', 'O firewall do Windows tem uma regra que bloqueia o Mobile Runner: o celular pode não chegar ao app. Libere o Mobile Runner no firewall.');
  if (own.includes('allow')) return item('ok', 'Firewall do Windows ligado e o Mobile Runner já aceita conexões dos aparelhos.');
  // Nothing is wrong yet: the system asks by itself, and only a refusal is a warning.
  return item('ok', 'Na primeira vez que um aparelho abrir o app pelo Runner, o Windows pode perguntar se o Mobile Runner pode receber conexões: clique em Permitir.');
}

/** Linux: only a firewall tool that answered says anything; without ufw or firewalld (or without permission to ask) nothing is claimed. */
export function linuxFirewallItem({ tool, output }) {
  const item = (status, message) => ({ id: 'firewall', status, message, fix: firewallFix });
  const on = tool === 'ufw' ? /^Status:\s*active/im.test(output) : /^running\b/i.test(output.trim());
  const off = tool === 'ufw' ? /^Status:\s*inactive/im.test(output) : /^not running\b/i.test(output.trim());
  if (off) return item('ok', `Firewall (${tool}) desligado: ele não impede os aparelhos de chegar ao Runner.`);
  if (on) return item('warn', `O firewall (${tool}) está ligado e pode impedir o celular de abrir o app pelo Runner e o QR de funcionar: libere a porta do app para a rede local.`);
  return null;
}

const commandOutput = async (name, args) => (await exec(await resolveBinary(name), args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024, shell: false })).stdout;

export async function windowsFirewall(run = commandOutput) {
  const read = args => run('netsh', ['advfirewall', ...args]).catch(() => '');
  const [state, rules] = await Promise.all([read(['show', 'currentprofile', 'state']), read(['firewall', 'show', 'rule', 'name=all', 'dir=in', 'verbose'])]);
  return windowsFirewallItem({ state, rules, execPath: process.execPath });
}

export async function linuxFirewall(run = commandOutput) {
  for (const [tool, args] of [['ufw', ['status']], ['firewall-cmd', ['--state']]]) {
    const output = await run(tool, args).catch(error => error?.stdout ?? '');
    const item = linuxFirewallItem({ tool, output: String(output) });
    if (item) return item;
  }
  return null;
}
