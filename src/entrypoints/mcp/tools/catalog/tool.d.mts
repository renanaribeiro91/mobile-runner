/** Sends a request to the Runner core and resolves with its answer. */
export type Call = (channel: string, payload: object) => Promise<any>;

/** What lasts across the calls of one client: the question a router left open. */
export interface Connection { memory?: any; /** The program that connected, by the name it gives. */ client?: string }

export interface Choice { id: string; name?: string }

export interface ToolDefinition {
  name: string;
  annotations: object;
  description: string;
  inputSchema: any;
  /** The values a field accepts, with the names a person says. */
  choices?: Record<string, Choice[]>;
  /** The sessions the tool reads from, in the order they are tried. */
  sessionPools?: ((session: any) => boolean)[];
  fillsEnvironment?: boolean;
  sessionOptional?: boolean;
  deviceFits?: (device: any) => boolean;
  requiredWhen?: (args: any) => string[];
  run: (args: any, call: Call, version: string, connection?: Connection) => Promise<any>;
}
