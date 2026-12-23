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
