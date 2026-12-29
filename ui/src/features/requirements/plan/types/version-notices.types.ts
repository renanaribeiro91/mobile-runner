/** Where the project, the tools and the device differ in version: `info` is solved by the Runner, `warn` may still stop the app. */
export type VersionNotice = { code: string; severity: 'info' | 'warn'; message: string; guide?: string };
