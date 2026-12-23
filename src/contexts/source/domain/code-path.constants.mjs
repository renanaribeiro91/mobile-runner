// @ts-check
/** How far the path from a screen to its calls is followed: files deep, files read and calls told. */
export const MAX_DEPTH = 4;
export const MAX_FILES = 30;
export const MAX_CALLS = 5;
/** Folders beside the project looked at for the server's code. */
export const MAX_NEIGHBOURS = 40;
/** Where a server says which address it answers, in the frameworks people use; `git grep -E`, any case. */
export const ROUTE_LINE = '@(Controller|Get|Post|Put|Patch|Delete|All|Path|RequestMapping|GetMapping|PostMapping|PutMapping|PatchMapping|DeleteMapping)[[:space:]]*\\(|\\[(Route|Http(Get|Post|Put|Patch|Delete))|(app|router|routes?|server|fastify|group|mux)\\.(get|post|put|patch|delete|all|route|use|handlefunc)[[:space:]]*\\(|(^|[^.[:alnum:]_])(re_)?path[[:space:]]*\\(|@[[:alnum:]_]+\\.(route|get|post|put|patch|delete)[[:space:]]*\\(';
export const EFFECT_FILE = /effect|saga|epic|thunk/i;
