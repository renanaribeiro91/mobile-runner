import { pathName } from '../../../../../../src/shared/domain/values/text/path-name.mjs';
import type { Exported, FileOutcome, Imported } from '../types/project-values.types';

export const noOutcome: FileOutcome = { text: '', undeclared: [], failure: '' };
export const importedFrom = (file: string, { imported, undeclared }: Imported): FileOutcome => ({ ...noOutcome, undeclared,
  text: imported.length ? `${imported.length === 1 ? '1 valor importado' : `${imported.length} valores importados`} de ${pathName(file)}.` : `${pathName(file)} não tem nenhuma variável deste ambiente.` });
export const exportedTo = ({ file, count, skipped }: Exported): FileOutcome => ({ ...noOutcome,
  text: count ? `${count === 1 ? '1 valor exportado' : `${count} valores exportados`} para ${pathName(file)}.${skipped.length ? ` Não cabem num .env e ficaram de fora: ${skipped.join(', ')}.` : ''}` : 'Nenhuma variável deste ambiente tem valor para exportar.' });
