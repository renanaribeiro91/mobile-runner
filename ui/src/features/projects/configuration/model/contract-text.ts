import type { ContractView } from '../types/contract-model.types';

const format = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
export const initialText = (view: ContractView) => view.contract ? format(view.contract) : view.text ?? format(view.draft?.contract ?? {});
