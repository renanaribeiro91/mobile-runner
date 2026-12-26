// @ts-check
export const IDENTITY = /^\s*\d+\)\s+([0-9A-F]{40})\s+"((?:Apple Development|iPhone Developer)[^"]*)"/gm;
export const TEAM = /\bOU\s*=\s*([A-Z0-9]{10})\b/;
export const TEAM_NAME = /(?:^|[,\s])O\s*=\s*((?:[^,\\]|\\.)+)/;
