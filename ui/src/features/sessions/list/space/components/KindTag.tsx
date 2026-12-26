/** The one tag every row and every open item carries: what it is, in the words of Nova sessão. */
export const KindTag = ({ kind, testId = true }: { kind: string; testId?: boolean }) => <span className="badge session-kind" data-testid={testId ? 'session-kind' : undefined}>{kind}</span>;
