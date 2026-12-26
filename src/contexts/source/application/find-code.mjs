// @ts-check
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { MAX_TERMS, MAX_TERM_CHARS } from '../domain/search/code-search.constants.mjs';
import { bestPlaces, foldText, judge, looseAccents, readTerm, snippet, strongWords, translationKey } from '../domain/search/code-search.mjs';
import { grepCode, hasCode, readCode } from '../infrastructure/git/search/code-grep.mjs';

/** @typedef {{ project: string, root: string, sha?: string }} Place */
/** @typedef {import('../domain/search/code-search.mjs').Term} Term */

const literal = (/** @type {string[]} */ values) => values.flatMap(value => ['-e', value]);
const allOf = (/** @type {string[]} */ words) => words.flatMap((word, at) => [...(at ? ['--and'] : []), '-e', word]);
const holds = (/** @type {string} */ line, /** @type {string} */ value) => line.toLowerCase().includes(value.toLowerCase());

/** The first search that answers for one term in one project; each one is looser than the one before. @param {Place} place @param {Term} term @param {{ file: string, line: number, text: string }[]} exact */
async function answer(place, term, exact) {
  for (const wanted of term.tries) { const hits = exact.filter(hit => holds(hit.text, wanted)); if (hits.length) return { hits, found: wanted }; }
  if (term.kind === 'path') return { hits: [], found: term.said };
  const [text] = term.tries, folded = foldText(text);
  const accented = (await grepCode(place, literal([looseAccents(text)]), { regex: true })).filter(hit => foldText(hit.text).includes(folded));
  if (accented.length) return { hits: accented, found: text };
  const words = strongWords(text);
  if (!words.length || (words.length === 1 && words[0] === text)) return { hits: [], found: text };
  return { hits: await grepCode(place, allOf(words)), found: words[0], partial: true };
}

/** A text that lives in a translation file is shown by whoever cites its key: that is the code of the screen. @param {Place} place @param {string} text @param {{ file: string }[]} hits */
async function usesOfTranslation(place, text, hits) {
  const file = hits.find(hit => hit.file.endsWith('.json'))?.file;
  const key = file && translationKey(await readCode(place, file) ?? '', text);
  if (!key) return [];
  return (await grepCode(place, literal([key]))).filter(hit => !hit.file.endsWith('.json')).map(hit => ({ ...hit, key }));
}

/** @param {Place} place @param {Term[]} terms */
async function searchPlace(place, terms) {
  // One reading of the project answers for the whole flow; only what it does not find is looked for again.
  const exact = await grepCode(place, literal([...new Set(terms.flatMap(term => term.tries))]));
  return Promise.all(terms.map(async term => {
    const { hits, found, partial } = await answer(place, term, exact);
    const translated = term.kind === 'text' && !partial ? await usesOfTranslation(place, term.tries[0], hits) : [];
    return [
      ...hits.map(hit => ({ project: place.project, file: hit.file, line: hit.line, text: snippet(hit.text, found), ...judge(hit, term, found), ...(partial ? { partial } : {}) })),
      ...translated.map(hit => ({ project: place.project, file: hit.file, line: hit.line, text: snippet(hit.text, hit.key), score: 80, why: `usa a tradução ${hit.key}` })),
    ];
  }));
}

/** The code beside a template, so the next reading goes straight to it. @param {Place | undefined} place @param {string} file */
async function besideTemplate(place, file) {
  const code = file.replace(/\.html$/, '.ts');
  return place && code !== file && await hasCode(place, code) ? { code } : {};
}

/**
 * Where each piece of a flow (a text on the screen, a route, an endpoint, an error) is in the code: the projects of the session first, the others only for what those do not have.
 * @param {{ terms: string[], places: Place[], others?: Place[] }} request
 */
export async function findCode({ terms: said, places, others = [] }) {
  requireCondition(Array.isArray(said) && said.length > 0 && said.length <= MAX_TERMS && said.every(term => typeof term === 'string' && term.trim().length > 1 && term.length <= MAX_TERM_CHARS && !/[\0\n\r]/.test(term)), 'CODE_SEARCH_TERMS');
  const terms = [...new Set(said.map(term => term.trim()))].map(readTerm);
  /** @type {any[][]} */
  const found = terms.map(() => []);
  /** @type {string[]} */
  const unread = [];
  const search = async (/** @type {Place[]} */ where) => {
    const open = terms.map((term, at) => ({ term, at })).filter(({ at }) => !found[at].length);
    if (!open.length) return;
    await Promise.all(where.map(async place => {
      try {
        const answers = await searchPlace(place, open.map(({ term }) => term));
        for (const [index, { at }] of open.entries()) found[at] = found[at].concat(answers[index]);
      }
      catch (error) { if (/** @type {any} */ (error).code === 'BINARY_NOT_FOUND') throw error; unread.push(place.project); }
    }));
  };
  await search(places);
  await search(others);
  const all = [...places, ...others];
  const results = await Promise.all(terms.map(async (term, at) => {
    const best = bestPlaces(found[at]);
    return { term: term.said, more: best.more, places: await Promise.all(best.places.map(async ({ score: _score, ...place }) => ({ ...place, ...await besideTemplate(all.find(item => item.project === place.project), place.file) }))) };
  }));
  const used = new Set(results.flatMap(result => result.places.map(place => place.project)));
  return { results, projects: all.filter(place => used.has(place.project)), ...(unread.length ? { unread } : {}) };
}
