import type { PrerequisiteLink } from '../types/prerequisites.types';

export function PrerequisiteItem({ item }: { item: PrerequisiteLink }) {
  return <li><strong>{item.title}</strong>{item.instructions.length > 0 && <>: {item.instructions.join(' ')}</>}{item.url && <> <a href={item.url} target="_blank" rel="noreferrer">Ver como instalar</a></>}</li>;
}
