// @ts-check
import { isPublicRegistryHost, registryFailure, registryWhat } from '../../../toolchain/domain/check-copy.mjs';

/** @param {{ pings: { url: string, result: any }[], vpn: any, authority?: { name: string, expiredAt?: string } | null }} input */
export function registryNetworkItem({ pings, vpn, authority = null }) {
  if (!pings.length) return null;
  const host = ping => new URL(ping.url).host;
  const item = (status, message, action, id = 'project-network') => ({
    id, status, message, what: registryWhat([...new Set(pings.map(host))].join(', ')),
    fix: { darwin: action, linux: action, win32: action },
  });
  const failed = pings.find(ping => ping.result.status !== 'ok' && !['REGISTRY_AUTH_MISSING', 'PROBE_UNAVAILABLE', 'PREFLIGHT_CANCELLED'].includes(ping.result.code));
  if (failed) {
    const target = host(failed);
    if (failed.result.tlsChainError) {
      // Trusting a certificate is the computer's (installed by IT), not the Runner's: say exactly which one is missing and who installs it.
      const expired = authority?.expiredAt ? `: a cópia instalada venceu em ${new Date(authority.expiredAt).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}` : '';
      return authority
        ? item('warn', `${target} usa um certificado emitido por “${authority.name}”, que este computador não reconhece${expired}.`, `Instale o certificado “${authority.name}” neste computador (numa empresa, quem fornece é a TI) e verifique de novo.`, 'corporate-ca')
        : item('warn', `${target} usa um certificado que este computador não reconhece.`, 'Instale neste computador o certificado usado por esse servidor (numa empresa, quem fornece é a TI) e verifique de novo.', 'corporate-ca');
    }
    if (isPublicRegistryHost(target) || failed.result.httpStatus) { const { message, action } = registryFailure(target, failed.result); return item('warn', message, action); }
    if (vpn?.tunnelDefaultRoute === true) return item('warn', `${target} não está acessível com a VPN ativa.`, 'Confira se essa VPN dá acesso a esse servidor e se o proxy do sistema está certo, e verifique de novo.');
    const { message, action } = registryFailure(target);
    return item('warn', message, action);
  }
  const auth = pings.find(ping => ping.result.code === 'REGISTRY_AUTH_MISSING');
  if (auth) return { ...item('warn', `${host(auth)} respondeu, mas exige autenticação.`, 'Informe o token em Ajustes e verifique de novo.'), code: 'REGISTRY_AUTH_MISSING' };
  const unavailable = pings.find(ping => ping.result.code === 'PROBE_UNAVAILABLE' || ping.result.code === 'PREFLIGHT_CANCELLED');
  if (unavailable) return item('warn', `Não foi possível verificar ${host(unavailable)}.`, 'O npm não abriu para fazer a conferência. Verifique de novo; se repetir, confira a linha do Node.');
  const hosts = [...new Set(pings.map(host))];
  return item('ok', `${hosts.length === 1 ? 'Acessível' : 'Acessíveis'}: ${hosts.join(', ')}.`, 'Nenhuma ação necessária.');
}
