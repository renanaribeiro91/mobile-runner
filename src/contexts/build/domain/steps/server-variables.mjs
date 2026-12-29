/** Where a declared command listens: the port the Runner reserved, as the command and its scripts read it. */
export const serverVariables = port => ({ MR_PORT: String(port), MR_HOST: 'localhost', MR_PUBLIC_URL: `http://localhost:${port}` });
/** What a ${NAME} in the contract's commands expands to: the Runner's names plus PORT and HOST, which only exist as placeholders and never reach the process env. */
export const argumentVariables = port => ({ ...serverVariables(port), PORT: String(port), HOST: 'localhost' });
