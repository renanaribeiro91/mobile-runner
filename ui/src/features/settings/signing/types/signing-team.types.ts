export type Team = { id: string; name?: string };
/** `vanished` is the team chosen before that this Mac no longer has. */
export type SigningTeams = { teams: Team[]; chosen: string; vanished: string; unreadable: boolean };
export type SigningNote = { text: string; failed: boolean };
