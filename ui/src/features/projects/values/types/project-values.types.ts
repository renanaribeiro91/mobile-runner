import type { Selection } from '../../detail/types/use-project-version.types';

/** `filled` is null until the vault answers. */
export type StoredValues = { filled: Set<string> | null; unreadable: boolean; failure: string };
/** The environment of one version whose values are read from or written to a file. */
export type ValuesPlace = { repositoryId: string; stage: string; selection: Selection };
/** What an import or an export did; `undeclared` came in the file and the project does not ask for. */
export type FileOutcome = { text: string; undeclared: string[]; failure: string };
export type Imported = { imported: string[]; undeclared: string[] };
export type Exported = { file: string; count: number; skipped: string[] };
