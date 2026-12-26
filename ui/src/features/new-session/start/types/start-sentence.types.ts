import type { Objective } from '../../choice/types/session-choice.types';

export type Choice = { chosen: boolean; objective: Objective; native: boolean; fromFile: boolean; noDevices: boolean; device?: string; ref: string; linked: number };
