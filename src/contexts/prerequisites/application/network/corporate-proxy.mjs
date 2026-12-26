// @ts-check
import { proxyCredentialsIgnored } from '../../../../shared/network/system-proxy.mjs';

/** The computer's proxy (environment or macOS Network settings); silent when the machine has none. */
export function corporateProxyItem({ source, proxy, pac }, env = process.env) {
  const item = (status, message, action) => ({ id: 'proxy', status, message, fix: { darwin: action, linux: action, win32: action } });
  if (pac) {
    let host = 'endereço ilegível'; try { host = new URL(pac).host; } catch { /* keep the generic name */ }
    return item('warn', `Este computador usa proxy por configuração automática (PAC em ${host}), que o Runner não lê.`,
      'Se os downloads falharem, defina HTTPS_PROXY com o endereço do proxy (ex.: http://proxy.empresa:8080) antes de abrir o Runner; numa empresa, a TI informa qual é.');
  }
  if (!proxy) return null;
  return item('ok', `Proxy detectado: ${proxy} (${source === 'system' ? 'Configurações de Rede do macOS' : 'variável de ambiente'}). ${proxyCredentialsIgnored(env) ? 'npm e downloads usam esse proxy; o Gradle e o Android SDK não, porque ele tem usuário e senha.' : 'npm, Gradle e downloads usam o mesmo proxy.'}`, 'Nenhuma ação necessária.');
}
