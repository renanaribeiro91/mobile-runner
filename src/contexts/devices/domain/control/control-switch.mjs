// @ts-check

/** Whether the agent may touch and type in a session: what the person chose there wins over the general choice. @param {boolean | undefined} chosen @param {boolean} general */
export const controlAllowed = (chosen, general) => chosen ?? general;
