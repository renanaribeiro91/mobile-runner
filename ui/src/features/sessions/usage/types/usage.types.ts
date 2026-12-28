export type Spent = { requests: number; sent: number; cached: number; written: number };
export type SpentBy = Spent & { name: string };
/** What the agents spent on a session. `unmeasured` and `unknown` are requests Claude keeps no amount or no record of: they are in no total. */
export type Usage = Spent & { unmeasured: number; unknown: number; actions: SpentBy[]; agents: SpentBy[]; skills: SpentBy[] };
