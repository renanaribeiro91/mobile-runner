import { checkBranch } from '../plan/code/check-code.mjs';
import { checkNode } from '../plan/machine/check-node.mjs';
import { checkRegistry, checkWorkspace } from '../plan/machine/check-dependencies.mjs';
import { checkConfig, checkStage } from '../plan/configuration/check-configuration.mjs';
import { checkRemote } from '../plan/configuration/check-links.mjs';
import { checkPlatform } from '../plan/machine/check-platform.mjs';
import { checkDisk, checkPort } from '../plan/machine/check-machine.mjs';

export const SHOWN_PLAN_MS = 30000;
export const MAX_SHOWN_PLANS = 20;
/** The checks in the order the screens show them. The first ones feed each other; the rest are read at the same time: the dependencies, the linked projects, the devices, the disk and the port. */
export const IN_ORDER = [['branch', checkBranch], ['node', checkNode], ['registry', checkRegistry], ['config', checkConfig], ['stage', checkStage]];
export const TOGETHER = [['workspace', checkWorkspace], ['remote', checkRemote], ['platform', checkPlatform], ['disk', checkDisk], ['port', checkPort]];
export const PROOFS = ['commitSha', 'dependencyKey', 'configDigest'];
