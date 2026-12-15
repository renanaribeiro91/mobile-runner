import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { ConfirmDialog } from './confirm';

export type ToolInstall = { status: string; step?: string; percent?: number; receivedBytes?: number; totalBytes?: number; message?: string; stage?: string };
export type InstallTarget = { id: 'node' | 'jdk' | 'android-sdk' | 'android-cmdline-tools' | 'android-emulator' | 'cocoapods' | 'ios-simulator-runtime' | 'git'; label: string; payload: object; needsLicense?: boolean; before?: InstallTarget };
export type Installer = { blocked?: boolean; state(target: InstallTarget): ToolInstall | undefined; start(target: InstallTarget): void; cancel(target: InstallTarget): void };

const steps: Record<string, string> = { download: 'Baixando…', verify: 'Verificando…', extract: 'Instalando…', licenses: 'Aplicando os termos…', packages: 'Instalando…', install: 'Instalando…', emulator: 'Instalando o emulador…', 'system-image': 'Baixando a imagem do sistema…', avd: 'Criando o aparelho virtual…', 'system-installer': 'Instalador do sistema aberto…', done: 'Finalizando…' };
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const size = (bytes: number) => bytes >= 1073741824 ? `${number.format(bytes / 1073741824)} GB` : `${Math.floor(bytes / 1048576)} MB`;
const progressOf = (state?: ToolInstall) => state?.receivedBytes && state.totalBytes && state.percent !== undefined ? ` ${size(state.receivedBytes)} de ${size(state.totalBytes)} (${state.percent}%)`
  : state?.percent !== undefined ? ` ${state.percent}%` : state?.receivedBytes ? ` ${size(state.receivedBytes)}` : '';
const licenseUrl = 'https://developer.android.com/studio/terms';

/** Which install to offer comes from the catalog (`installId`, decided by the core for this system); this only shapes the button. */
export function targetFor(installId?: string | null, version?: string, jdkMissing = false): InstallTarget | null {
  const jdk: InstallTarget = { id: 'jdk', label: 'Instalar Java', payload: { id: 'jdk', version: '21' } };
  if (installId === 'jdk') return jdk;
  if (installId === 'android-sdk') {
    const sdk: InstallTarget = { id: 'android-sdk', label: 'Instalar Android SDK', payload: { id: 'android-sdk', acceptLicenses: true }, needsLicense: true };
    return jdkMissing ? { ...sdk, label: 'Instalar Java e Android SDK', before: jdk } : sdk;
  }
  if (installId === 'android-cmdline-tools') return { id: 'android-cmdline-tools', label: 'Atualizar', payload: { id: 'android-cmdline-tools' } };
  if (installId === 'android-emulator') {
    const emulator: InstallTarget = { id: 'android-emulator', label: 'Instalar emulador Android', payload: { id: 'android-emulator', acceptLicenses: true }, needsLicense: true };
    return jdkMissing ? { ...emulator, label: 'Instalar Java e emulador Android', before: jdk } : emulator;
  }
  if (installId === 'ios-simulator-runtime') return { id: 'ios-simulator-runtime', label: 'Instalar simulador do iPhone', payload: { id: 'ios-simulator-runtime' } };
  if (installId === 'git') return { id: 'git', label: 'Instalar Git', payload: { id: 'git' } };
  if (installId === 'cocoapods') return { id: 'cocoapods', label: 'Instalar CocoaPods', payload: { id: 'cocoapods' } };
  return installId === 'node' && version ? { id: 'node', label: `Instalar Node ${version.split('.')[0]}`, payload: { id: 'node', version } } : null;
}

export function InstallTool({ target, installer }: { target: InstallTarget; installer: Installer }) {
  const [asking, setAsking] = useState(false);
  const state = installer.state(target);
  const running = state?.status === 'started' || state?.status === 'cancelling';
  return <span className="install-tool">
    <span className="inline">
      {running
        ? <><span role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" /> {state?.status === 'cancelling' ? 'Cancelando…' : `${state?.stage ? `${state.stage}: ` : ''}${steps[state?.step ?? ''] ?? 'Instalando…'}${progressOf(state)}`}</span>
          <button type="button" className="danger" onClick={() => installer.cancel(target)} disabled={state?.status === 'cancelling'}>Cancelar</button></>
        : state?.status !== 'waiting' && <button type="button" disabled={installer.blocked} onClick={() => target.needsLicense ? setAsking(true) : installer.start(target)}>{installer.blocked ? 'Verificando…' : target.label}</button>}
    </span>
    {state?.status === 'waiting' && <span role="status">Conclua no instalador do sistema; o Runner confere quando você voltar.</span>}
    {state?.status === 'failed' && <span role="alert">{state.message}</span>}
    {state?.status === 'cancelled' && <span className="hint" role="status">Instalação cancelada.</span>}
    {target.needsLicense && <ConfirmDialog open={asking} title="Termos do Android SDK" confirmLabel="Aceitar e instalar" confirmTone="primary"
      onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); installer.start(target); }}>
      <p>O Android SDK é distribuído pelo Google e só pode ser instalado depois que você aceita o Contrato de Licença do Android SDK.</p>
      <p><a href={licenseUrl} target="_blank" rel="noreferrer">Ler os termos completos</a></p>
    </ConfirmDialog>}
  </span>;
}
