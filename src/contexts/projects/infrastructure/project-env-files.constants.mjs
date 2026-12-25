// dotenv's own pattern: a quoted value may span lines when its closing quote exists, a trailing `# comment` is cut, an unclosed quote is plain text of its line.
export const ENTRY = /^[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=[ \t]*('(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`|[^#\r\n]*)[^\r\n]*$/gm;
