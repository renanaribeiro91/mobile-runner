import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import { ANDROID_TERMS_URL } from '../../../../../../src/shared/domain/devices/android-terms.constants.mjs';

/** Google's terms, accepted by the person before anything of the Android SDK is downloaded. */
export function LicenseDialog({ open, onCancel, onAccept }: { open: boolean; onCancel: () => void; onAccept: () => void }) {
  return <ConfirmDialog open={open} title="Termos do Android SDK" confirmLabel="Aceitar e instalar" confirmTone="primary" onCancel={onCancel} onConfirm={onAccept}>
    <p>O Android SDK e o Android Studio são do Google e só podem ser instalados depois que você aceita o Contrato de Licença do Android SDK.</p>
    <p><a href={ANDROID_TERMS_URL} target="_blank" rel="noreferrer">Ler os termos completos</a></p>
  </ConfirmDialog>;
}
