import type { Objective } from './session-choice.types';

export type Choice = { chosen: boolean; objective: Objective; native: boolean; fromFile: boolean; noDevices: boolean; device?: string; ref: string; linked: number };
