export type Payload = Record<string, unknown>;
export type Task = { id: string; task: string; payload: Payload };
export type Handler = (payload: Payload) => Promise<unknown>;
