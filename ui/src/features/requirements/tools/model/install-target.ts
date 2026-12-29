import { INSTALLABLE_TOOLS } from '../../../../../../src/shared/domain/devices/installable-tools.mjs';
import type { InstallTarget } from '../types/install-tool.types';

/** Which install to offer comes from the catalog (`installId`, decided by the core for this system); the button is shaped by the one list of installable tools. */
export function targetFor(installId?: string | null, version?: string, jdkMissing = false): InstallTarget | null {
  const tool = installId ? INSTALLABLE_TOOLS[installId] : undefined;
  if (!installId || !tool || (installId === 'node' && !version)) return null;
  const target: InstallTarget = { id: installId, label: tool.versioned && version ? `${tool.label} ${version.split('.')[0]}` : tool.label,
    payload: { id: installId, ...(tool.versioned && version ? { version } : {}), ...(tool.licensed ? { acceptLicenses: true } : {}) }, ...(tool.licensed ? { needsLicense: tool.licensed } : {}) };
  return tool.needsJava && jdkMissing ? { ...target, label: target.label.replace('Instalar ', 'Instalar Java e '), before: targetFor('jdk') ?? undefined } : target;
}
