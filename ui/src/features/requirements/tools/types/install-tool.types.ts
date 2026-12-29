export type ToolInstall = { status: string; step?: string; percent?: number; receivedBytes?: number; totalBytes?: number; message?: string; stage?: string };
export type InstallTarget = { id: string; label: string; payload: object; needsLicense?: 'android' | 'xcode'; optional?: boolean; before?: InstallTarget };
export type Installer = { state(target: InstallTarget): ToolInstall | undefined; start(target: InstallTarget): void; cancel(target: InstallTarget): void; startAll(targets: InstallTarget[]): void; queue: { done: number; total: number; waiting: string[] } | null };
