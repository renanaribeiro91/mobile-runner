export type Platform = 'android' | 'ios';
export type Model = { id: string; name: string; family: string; size?: string; systems?: string[] };
export type Choices = { models: Model[]; systems: { id: string; name: string }[]; need?: string };
export type CreatedDevice = { id: string; name: string };
