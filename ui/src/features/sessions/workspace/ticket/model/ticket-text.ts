const kindOf = (name: string) => name.includes('/') ? name.slice(0, name.indexOf('/') + 1) : name;
export const listOf = (names: string[]) => new Intl.ListFormat('pt-BR').format([...new Set(names.map(kindOf))]);
