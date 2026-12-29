import { Disclosure } from '../../../../shared/text/components/Disclosure';
import type { ProjectsNote as Note } from '../types/machine.types';

/** One line, however many projects there are; the names only for who opens it. */
export function ProjectsNote({ note: { summary, guide, groups } }: { note: Note }) {
  return <Disclosure summary={summary}>
    {groups.map(({ text, names }) => <div className="projects-note" key={text}><p className="hint">{text}</p><p>{names.join(', ')}</p></div>)}
    {guide && <a href={guide} target="_blank" rel="noreferrer">Como resolver no projeto</a>}
  </Disclosure>;
}
