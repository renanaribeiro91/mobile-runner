import { ArrowLeft, ExternalLink, Grid2X2, House, Minimize2, RotateCcw } from 'lucide-react';
import type { Input } from '../../touch/types/device-input.types';
import { BRING_BACK_TIP, CLOSE_WINDOW_TIP, OPEN_EMULATOR_TIP, OPEN_SIMULATOR_TIP, START_OVER_TIP } from '../constants/device-tips.constants';
import { DeviceTooltip } from './DeviceTooltip';
import type { DeviceWindowState } from '../hooks/use-device-window';

function DeviceToolIcon({ kind }: { kind: 'back' | 'home' | 'apps' }) {
  const Icon = { back: ArrowLeft, home: House, apps: Grid2X2 }[kind];
  return <Icon size={18} strokeWidth={1.7} aria-hidden="true" />;
}
/** The device's own keys, its window and starting the app over. */
export function DeviceButtons({ ios, emulator, canOpenOutside, canStartOver, device, send }: { ios: boolean; emulator?: boolean; canOpenOutside: boolean; canStartOver: boolean; device: DeviceWindowState; send: (input: Input) => void }) {
  return <fieldset className="device-tools-group"><legend className="sr-only">Teclas do aparelho</legend>
    {!ios && <DeviceTooltip label="Voltar (Esc)"><button type="button" aria-label="Voltar" onClick={() => send({ action: 'key', key: 'back' })}><DeviceToolIcon kind="back" /></button></DeviceTooltip>}
    <DeviceTooltip label="Início"><button type="button" aria-label="Início" onClick={() => send({ action: 'key', key: 'home' })}><DeviceToolIcon kind="home" /></button></DeviceTooltip>
    {!ios && <DeviceTooltip label="Apps recentes"><button type="button" aria-label="Apps recentes" onClick={() => send({ action: 'key', key: 'apps' })}><DeviceToolIcon kind="apps" /></button></DeviceTooltip>}
    {canOpenOutside && !device.outside?.closeOutside && !device.outside?.restart && <DeviceTooltip label={emulator ? OPEN_EMULATOR_TIP : OPEN_SIMULATOR_TIP}><button type="button" aria-label="Abrir fora do Runner" disabled={device.working} aria-busy={device.working} onClick={() => { void device.moveWindow('open', false); }}><ExternalLink size={16} aria-hidden="true" /></button></DeviceTooltip>}
    {canOpenOutside && device.outside?.closeOutside && <DeviceTooltip label={emulator ? BRING_BACK_TIP : CLOSE_WINDOW_TIP}><button type="button" aria-label={emulator ? 'Trazer de volta para o Runner' : 'Fechar a janela'} disabled={device.working} aria-busy={device.working} onClick={() => { void device.moveWindow('close', false); }}><Minimize2 size={16} aria-hidden="true" /></button></DeviceTooltip>}
    {canStartOver && <DeviceTooltip label={START_OVER_TIP}><button type="button" aria-label="Começar do zero" disabled={device.working} aria-busy={device.working} onClick={() => device.setAsking('start-over')}><RotateCcw size={16} aria-hidden="true" /></button></DeviceTooltip>}
  </fieldset>;
}
