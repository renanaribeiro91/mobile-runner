export type CopyResult = { copied: boolean; text: string };
export type GuideClick = { kind: 'guide'; file: string; anchor?: string } | { kind: 'copy'; text: string };
