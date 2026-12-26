// @ts-check
/**
 * Whether a link a version commits stays inside the project: relative, going up only from its own folder and never above the root.
 * Going up after a name is refused: that name may be another link, and the way up from where it leads is not the one written.
 * @param {string} location the link's path in the project @param {string} target what it points to
 */
export function staysInProject(location, target) {
  if (!target || /^[/\\]|^[A-Za-z]:|[\\\0]/.test(target)) return false;
  const steps = target.split('/').filter(step => step && step !== '.');
  const ups = steps.findIndex(step => step !== '..');
  if (ups < 0) return false;
  return !steps.slice(ups).includes('..') && ups <= location.split('/').length - 1;
}
