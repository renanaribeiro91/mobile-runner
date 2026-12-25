import { messageFor } from '../../../shared/runner/runner-error';
import type { ToolInstall } from '../../requirements/model/install-tool.types';

export type InstallEvent = { id: string; status: string; step?: string; code?: string; percent?: number; receivedBytes?: number; totalBytes?: number };

/** What one tool's line shows for an event of its install: a download says how much of it came, the other steps only their own bytes. */
export function toolProgress({ status, step, code, percent, receivedBytes, totalBytes }: InstallEvent): ToolInstall {
  const downloading = step === 'download';
  const share = percent ?? (downloading && totalBytes && receivedBytes !== undefined ? Math.min(100, Math.floor(receivedBytes / totalBytes * 100)) : undefined);
  return { status, step, percent: share, receivedBytes: downloading ? undefined : receivedBytes, totalBytes: downloading ? undefined : totalBytes, message: status === 'failed' ? messageFor(code ?? 'TOOLCHAIN_INSTALL_FAILED') : undefined };
}
