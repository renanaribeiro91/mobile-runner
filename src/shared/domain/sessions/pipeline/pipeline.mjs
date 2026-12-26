/**
 * Which Android flavor or iOS scheme an environment builds, and whether the person must choose:
 * only when the project has several and none can be decided (by name, by the registration map, or "App").
 */
export function nativeChoice(platform, environment, { flavors = [], schemes = [], chosen, mapped } = {}) {
  if (platform === 'android' && flavors.length) {
    const effective = chosen ?? mapped ?? flavors.find(name => name.toLowerCase() === environment);
    return { kind: 'flavor', options: flavors, chosen: flavors.includes(effective) ? effective : undefined, needed: !flavors.includes(effective) };
  }
  if (platform === 'ios' && schemes.length > 1) {
    const effective = chosen ?? (schemes.includes('App') ? 'App' : undefined);
    return { kind: 'scheme', options: schemes, chosen: schemes.includes(effective) ? effective : undefined, needed: !schemes.includes(effective) };
  }
  return null;
}

/** The native preparation when the project declares no steps: its own build script, then Capacitor copy and update (never `cap sync` hooks). */
export function defaultNativeSteps(platform, scripts = {}) {
  return [...(typeof scripts.build === 'string' ? [['npm', 'run', 'build']] : []), ['npx', 'cap', 'copy', platform], ['npx', 'cap', 'update', platform]];
}
