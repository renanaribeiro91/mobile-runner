import { useState } from 'react';
import { LIMIT } from '../constants/long-text.constants.ts';

/** A message that may be long (an address, a path, a tool's own words): its start, and the rest on request. It wraps anywhere, so it never widens its card. */
export function LongText({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > LIMIT;
  return <span className="long-text">{long && !all ? `${text.slice(0, LIMIT).trimEnd()}…` : text}
    {long && <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver mais'}</button>}</span>;
}
