// @ts-check
/** The version of an Android Studio as Google writes it, from its build number: AI-262.10968.63.2623.17261753 is the 2026.2.3. @param {string} build */
export function studioVersion(build) {
  const release = /^(?:AI-)?\d+\.\d+\.\d+\.(\d{2})(\d)(\d)\d*\./.exec(build);
  return release ? `20${release[1]}.${release[2]}.${release[3]}` : null;
}
