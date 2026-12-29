import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import type { InstallTarget } from '../types/install-tool.types';
import { AndroidTerms } from './AndroidTerms';
import { XcodeTerms } from './XcodeTerms';

/** The terms of Google or Apple, accepted by the person before the Runner goes on. */
export function LicenseDialog({ terms, open, onCancel, onAccept }: { terms: InstallTarget['needsLicense']; open: boolean; onCancel: () => void; onAccept: () => void }) {
  const xcode = terms === 'xcode';
  return <ConfirmDialog open={open} title={xcode ? 'Termos do Xcode' : 'Termos do Android SDK'} confirmLabel={xcode ? 'Aceitar' : 'Aceitar e instalar'} confirmTone="primary" onCancel={onCancel} onConfirm={onAccept}>
    {xcode ? <XcodeTerms /> : <AndroidTerms />}
  </ConfirmDialog>;
}
