// @ts-check
import { plain } from '../report/session-report.mjs';
// What goes to a ticket is read by people outside the team: it never identifies or authenticates someone.

/** A person's document or phone inside a screen text never reaches the file. */
export const safe = (/** @type {string | undefined} */ text) => plain(String(text ?? '')).replace(/\d[\d.\-/ ]{5,}\d/g, '•••').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '•••').trim();
/** The answer of a request that failed, without what identifies or authenticates someone. */
export const safeBody = (/** @type {string} */ text) => safe(text.replace(/("[^"]*(?:token|senha|password|secret|jwt|cpf|cnpj|e-?mail|telefone|phone|celular|nome|carteir)[^"]*"\s*:\s*)(?:"(?:\\.|[^"\\])*"|-?\d[\d.]*)/gi, '$1"•••"'));
