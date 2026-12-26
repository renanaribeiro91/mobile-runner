import { bytesText } from '../../../../../../src/shared/domain/values/size/bytes.mjs';
import type { ToolInstall } from '../types/install-tool.types';

export const progressOf = (state?: ToolInstall) => state?.receivedBytes && state.totalBytes && state.percent !== undefined ? ` ${bytesText(state.receivedBytes)} de ${bytesText(state.totalBytes)} (${state.percent}%)`
  : state?.percent !== undefined ? ` ${state.percent}%` : state?.receivedBytes ? ` ${bytesText(state.receivedBytes)}` : '';
