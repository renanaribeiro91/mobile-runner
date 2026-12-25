import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { ConfirmDialog } from '../../../shared/components/confirm';
import { INSTALLABLE_TOOLS } from '../../../../../src/shared/domain/devices/installable-tools.mjs';
import { bytesText } from '../../../../../src/shared/domain/values/bytes.mjs';

export type ToolInstall = { status: string; step?: string; percent?: number; receivedBytes?: number; totalBytes?: number; message?: string; stage?: string };
export type InstallTarget = { id: string; label: string; payload: object; needsLicense?: boolean; before?: InstallTarget };
export type Installer = { blocked?: boolean; state(target: InstallTarget): ToolInstall | undefined; start(target: InstallTarget): void; cancel(target: InstallTarget): void; startAll(targets: InstallTarget[]): void; queue: { done: number; total: number } | null };

const steps: Record<string, string> = { download: 'Baixando…', verify: 'Verificando…', extract: 'Instalando…', licenses: 'Aplicando os termos…', packages: 'Instalando…', install: 'Instalando…', emulator: 'Instalando o emulador…', 'system-image': 'Baixando a imagem do sistema…', avd: 'Criando o aparelho virtual…', 'system-installer': 'Instalador do sistema aberto…', done: 'Finalizando…' };
const progressOf = (state?: ToolInstall) => state?.receivedBytes && state.totalBytes && state.percent !== undefined ? ` ${bytesText(state.receivedBytes)} de ${bytesText(state.totalBytes)} (${state.percent}%)`
  : state?.percent !== undefined ? ` ${state.percent}%` : state?.receivedBytes ? ` ${bytesText(state.receivedBytes)}` : '';
const licenseUrl = 'https://developer.android.com/studio/terms';

/** Which install to offer comes from the catalog (`installId`, decided by the core for this system); the button is shaped by the one list of installable tools. */
export function targetFor(installId?: string | null, version?: string, jdkMissing = false): InstallTarget | null {
  const tool = installId ? INSTALLABLE_TOOLS[installId] : undefined;
  if (!installId || !tool || (installId === 'node' && !version)) return null;
  const target: InstallTarget = { id: installId, label: tool.versioned && version ? `${tool.label} ${version.split('.')[0]}` : tool.label,
    payload: { id: installId, ...(tool.versioned && version ? { version } : {}), ...(tool.licensed ? { acceptLicenses: true } : {}) }, ...(tool.licensed ? { needsLicense: true } : {}) };
  return tool.needsJava && jdkMissing ? { ...target, label: target.label.replace('Instalar ', 'Instalar Java e '), before: targetFor('jdk') ?? undefined } : target;
}

/** Google's terms, accepted by the person before anything of the Android SDK is downloaded. */
export function LicenseDialog({ open, onCancel, onAccept }: { open: boolean; onCancel: () => void; onAccept: () => void }) {
  return <ConfirmDialog open={open} title="Termos do Android SDK" confirmLabel="Aceitar e instalar" confirmTone="primary" onCancel={onCancel} onConfirm={onAccept}>
    <p>O Android SDK e o Android Studio são do Google e só podem ser instalados depois que você aceita o Contrato de Licença do Android SDK.</p>
    <p><a href={licenseUrl} target="_blank" rel="noreferrer">Ler os termos completos</a></p>
  </ConfirmDialog>;
}

/** `help`: the official page of the tool, offered when the Runner could not install it. */
export function InstallTool({ target, installer, help }: { target: InstallTarget; installer: Installer; help?: string | null }) {
  const [asking, setAsking] = useState(false);
  const state = installer.state(target);
  const running = state?.status === 'started' || state?.status === 'cancelling';
  return <span className="install-tool">
    <span className="inline">
      {running
        ? <><span role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" /> {state?.status === 'cancelling' ? 'Cancelando…' : `${state?.stage ? `${state.stage}: ` : ''}${steps[state?.step ?? ''] ?? 'Instalando…'}${progressOf(state)}`}</span>
          <button type="button" className="danger" onClick={() => installer.cancel(target)} disabled={state?.status === 'cancelling'}>Cancelar</button></>
        : state?.status !== 'waiting' && <button type="button" disabled={installer.blocked} onClick={() => target.needsLicense ? setAsking(true) : installer.start(target)}>{installer.blocked && !installer.queue ? 'Verificando…' : target.label}</button>}
    </span>
    {state?.status === 'waiting' && <span role="status">Conclua na janela que abriu; o Runner confere quando você voltar.</span>}
    {state?.status === 'failed' && <><span role="alert">{state.message}</span>{help && <a href={help} target="_blank" rel="noreferrer">Ver como instalar</a>}</>}
    {state?.status === 'cancelled' && <span className="hint" role="status">Instalação cancelada.</span>}
    {target.needsLicense && <LicenseDialog open={asking} onCancel={() => setAsking(false)} onAccept={() => { setAsking(false); installer.start(target); }} />}
  </span>;
}
