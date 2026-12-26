export const neither = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} nem ${names.at(-1)}`;
