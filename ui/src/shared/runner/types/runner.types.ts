export type RunnerEvent = { event?: string; payload?: { id?: string; sessionId?: string; version?: string; status?: string; state?: string; reason?: string; step?: string; receivedBytes?: number; totalBytes?: number; code?: string; installedVersion?: string } };
export type Payload = RunnerEvent['payload'];
export type Listener = (payload: Payload, event: string) => void;
