// @ts-check
/** The names whose value identifies or authenticates someone; the name of a thing (a screen, a button, a product) stays. */
export const PRIVATE_NAME = /token|senha|password|passwd|secret|jwt|authorization|cookie|credential|api[-_]?key|cpf|cnpj|e-?mail|telefone|phone|celular|nome(?!s?[_-]?(?:tela|evento|bot[aã]o|produto|p[aá]gina|app|servi[cç]o|plano|arquivo|categoria|componente|fluxo))|(?:first|last|full|user|customer)[_-]?name|carteir|benefici|paciente|titular|nasc|birth|endere[cç]o|logradouro|(?:^|_)cep$/i;
/** A document, a phone or a card written as digits, with or without marks. */
export const LONG_DIGITS = /\d[\d.\-/ ]{5,}\d/g;
export const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
/** Digits that name nobody: a date the way a server writes it, or a decimal value. */
export const HARMLESS_DIGITS = /^(?:\d{4}-\d{2}-\d{2}(?: \d{2})?|\d+\.\d+)$/;
/** A whole number from this many digits on may be a document or a phone. */
export const DOCUMENT_DIGITS = 10;
/** Now, in milliseconds, is a number of 13 digits: it is a moment, not a document. */
export const MOMENTS = [1_500_000_000_000, 2_200_000_000_000];
