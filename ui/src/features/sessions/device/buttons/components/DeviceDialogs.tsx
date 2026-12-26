import { ConfirmDialog } from '../../../../../shared/choice/components/ConfirmDialog';
import type { DeviceWindowState } from '../hooks/use-device-window';

/** What restarts the device or erases the app asks first. */
export function DeviceDialogs({ emulator, device: { asking, setAsking, moveWindow, startOver } }: { emulator?: boolean; device: DeviceWindowState }) {
  return <>
    {emulator && (asking === 'open' || asking === 'close') && <ConfirmDialog open title={asking === 'open' ? 'Abrir fora do Runner?' : 'Trazer de volta para o Runner?'} confirmLabel={asking === 'open' ? 'Reiniciar com janela' : 'Reiniciar sem janela'} confirmTone="primary" onCancel={() => setAsking(null)} onConfirm={() => { void moveWindow(asking, true); }}>
      <p>{asking === 'open' ? 'O emulador vai reiniciar com janela; a sessão reinstala o app.' : 'O emulador vai reiniciar sem janela e o app abre de novo. A sessão, os logs e o Live Reload continuam.'}</p>
    </ConfirmDialog>}
    {asking === 'start-over' && <ConfirmDialog open title="Começar do zero?" confirmLabel="Começar do zero" onCancel={() => setAsking(null)} onConfirm={() => { void startOver(); }}>
      <p>O app sai deste aparelho, com o login e os dados dele, e o app desta sessão é instalado de novo e aberto. A sessão, os logs e o Live Reload continuam.</p>
    </ConfirmDialog>}
  </>;
}
