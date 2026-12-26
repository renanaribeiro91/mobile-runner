/** The address of a guide's heading, the same one GitHub gives it but without accents: `[texto](guia.md#endereco)`. */
export const headingSlug = (title: string) => title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-');
