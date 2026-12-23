// @ts-check
export const MAX_PATHS = 40;
export const MAX_NOTICES = 20;
/** What a saved path may repeat. Typing is not here: a path never keeps what was typed. */
export const PATH_ACTIONS = new Set(['tap', 'long_press', 'scroll', 'swipe', 'press']);
export const PATH_KEYS = new Set(['back', 'escape', 'home']);
/** The fields of a step that a path keeps; a ref, a point and a typed text belong to one screen or one person. */
export const PATH_FIELDS = ['action', 'target', 'near', 'inside', 'direction', 'amount', 'until', 'maxScrolls', 'key', 'expect', 'timeoutMs', 'wait'];
/** Words of a button that records, erases, buys or accepts something. Compared with the text without accents, in lower case. */
export const WRITES = /\b(?:exclu(?:ir|a)|apag(?:ar|ue)|delet(?:ar|e)|remov(?:er|a)|pag(?:ar|ue)|compr(?:ar|e)|transf(?:erir|ira)|envi(?:ar|e)|salv(?:ar|e)|confirm(?:ar|e|o)|finaliz(?:ar|e)|conclu(?:ir|a)|assin(?:ar|e)|contrat(?:ar|e)|aceit(?:ar|e|o)|concord(?:ar|o)|autoriz(?:ar|e|o)|permit(?:ir|a|o)|sim|cancel(?:ar|e) \w+|remove|pay|buy|purchase|send|save|confirm|submit|sign|accept|agree|allow|yes)\b/;
/** What looks like it belongs to one person: a number of three digits or more, an e-mail, a greeting with a name. */
export const PERSONAL = /\d[\d./-]*\d[\d./-]*\d|@|\b(?:ola|oi|bom dia|boa tarde|boa noite|hello|hi)\b[,!]? \w/;
