// @ts-check

/** Whether the device's control may run in one place (a session, the Mirroring page): what the person chose there wins over the general switch. @param {boolean | undefined} chosen @param {boolean} general */
export const controlAllowed = (chosen, general) => chosen ?? general;
