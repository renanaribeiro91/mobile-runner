export type PlanItemAction =
  | { kind: 'start-project'; repositoryId: string; label: string }
  | { kind: 'stop-session'; sessionId: string; label: string; project?: string; users?: string[] }
  | { kind: 'stop-port-owner'; port: number; pid: number; label: string }
  | { kind: 'install-tool'; installId: string; version?: string; label: string };
export type Notice = { text: string; action?: PlanItemAction };
