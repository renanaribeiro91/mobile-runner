// @ts-check
/** A rule switched off in Windows, in English or Portuguese (netsh may garble the accent). */
export const RULE_OFF = /^\s*(?:Enabled|Habilitad[oa]|Ativad[oa])\s*:\s*(?:No|N\S{1,2}o)\s*$/im;
