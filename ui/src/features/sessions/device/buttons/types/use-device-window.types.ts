export type DeviceWindow = { outside: boolean; closeOutside: boolean; openOutside: boolean; restart: boolean };
export type Options = { sessionId: string; canOpenOutside: boolean; live: boolean; setNotice: (text: string) => void; /** The device is on again: its picture starts over. */ onRestarted: () => void; onBack: () => void };
