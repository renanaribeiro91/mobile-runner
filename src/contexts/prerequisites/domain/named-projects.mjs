// @ts-check
import { NAMED_AT_MOST } from './named-projects.constants.mjs';

/** The projects of a sentence: by name while they fit, by how many once they do not. @param {string[]} names */
export const namedProjects = names => names.length > NAMED_AT_MOST ? `${names.length} projetos` : names.join(', ');
