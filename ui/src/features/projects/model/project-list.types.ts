import type { Repository, BrokenRepository } from './repository.types';

export type Props = { repositories: Repository[]; broken: BrokenRepository[]; running: Set<string>; onOpen: (id: string) => void; onRemove: (id: string) => void; onAdded: (id: string) => void };
