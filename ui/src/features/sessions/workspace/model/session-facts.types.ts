/** What a session or an install is, one field each: the list reads its columns from it and the open item shows the same fields with their labels. */
export type RowView = { id: string; state: string; kind: string; label: string; version: string; code: string; stage: string; variant: string; platform: string; device: string;
  status: [string, string | undefined]; createdAt?: string; updatedAt?: string; ended: boolean; relation: string };
export type Fact = { label: string; value: string; platform?: string; testId: string };
