import type { ChildProcess } from 'node:child_process';
import type { Socket } from 'node:net';

/** One physical iPhone as the agent sees it: how it is signed and how this Mac reaches it. */
export interface DeviceTarget {
  hardwareUdid: string;
  arch: string;
  team: string;
  bundleId: string;
  /** What devicectl calls the phone, when its iOS opens the installed agent without Xcode. */
  coreDevice?: string;
  forward: (port: number, announced?: () => string[]) => Promise<Forward>;
  stream?: (port: number) => Promise<Socket>;
}

/** A local port that leads to a port of the phone. */
export interface Forward {
  port: number;
  failure?: () => any;
  close: () => Promise<void>;
}

/** A running agent: what is needed to use it, to leave it for the next session and to end it. */
export interface Agent {
  child: ChildProcess;
  done: Promise<number>;
  client: any;
  xctestrun: string;
  forwarded?: Forward;
  forwardedScreen?: Forward;
  screenPort: number;
  relayToken?: string;
  closeApp?: () => Promise<unknown>;
  inUse?: () => boolean;
  parkedMs?: number;
  timer?: NodeJS.Timeout;
}

/** A command being followed: its end, its last lines and how much it has written. */
export interface LoggedRun {
  child: ChildProcess;
  done: Promise<number>;
  tail: () => string[];
  output: () => number;
}

export interface ProcessRegistry {
  remember: (pid: number | undefined) => Promise<void>;
  forget: (pid: number | undefined) => Promise<void>;
}

/** What the manager knows about its agent, shared by the pieces that open, watch and stop it. */
export interface AgentState {
  phase: 'idle' | 'building' | 'launching' | 'ready' | 'failed';
  restarts: number;
  starting?: Promise<any>;
  failure?: any;
  failedAt: number;
  running?: Agent;
  stopped: boolean;
  device?: DeviceTarget;
  forwarded?: Forward;
  forwardedScreen?: Forward;
  screenPort: number;
  directMisses: number;
  unheard: boolean;
  silenced: boolean;
  relayToken: string;
}

/** What opening an agent needs from its manager. */
export interface WdaContext {
  state: AgentState;
  udid: string;
  aside: boolean;
  appInFront: () => string | undefined;
  env: Record<string, string>;
  xcrun?: string;
  spawnImpl: typeof import('../../../../../../shared/process/execution/child/child.mjs').spawn;
  registry: ProcessRegistry;
  clientOf: typeof import('./wda-client.mjs').createWdaClient;
  launchTimeoutMs: number;
  silentOpenMs: number;
  now: () => number;
  viaVpn: (address: string) => Promise<boolean | null>;
  onAutomation?: (udid: string, outcome: 'ok' | 'missing') => void;
  watch: (agent: Agent, onExit?: () => void) => void;
}
