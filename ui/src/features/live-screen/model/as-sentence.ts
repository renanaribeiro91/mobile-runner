/** What the person can do, as the core tells it inside other sentences, on its own line. */
export const asSentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`;
