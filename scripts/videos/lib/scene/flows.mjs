// Fluxos reutilizáveis entre cenas. Só usa role/nome acessível (textos em labels.mjs).
export const openNav = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name }).click();
