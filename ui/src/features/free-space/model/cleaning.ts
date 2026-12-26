import { bytesText } from '../../../../../src/shared/domain/values/size/bytes.mjs';
import type { Cleaning, Result } from '../types/free-space.types';
import { nameOf, reasonOf } from './usage';

export const nothingCleaned: Cleaning = { busy: false, message: '', failures: [] };
export const cleaned = ({ bytesFreed, failed }: Result): Cleaning => ({ busy: false, message: `${bytesText(bytesFreed)} liberados.`,
  failures: failed.map(item => `${nameOf(item.group)}: ${item.name} continua ocupando espaço porque ${reasonOf(item.code)} (${item.code}).`) });
