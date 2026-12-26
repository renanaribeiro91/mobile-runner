import type { CatalogEntry } from '../types/agent-catalog.types';

export const SkillCard = ({ entry, agent = false }: { entry: CatalogEntry; agent?: boolean }) => <li className="agent-skill" data-agent={agent || undefined}><strong>{entry.title}</strong><span className="hint">{entry.text}</span></li>;
