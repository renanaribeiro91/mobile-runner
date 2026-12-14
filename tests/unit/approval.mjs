/** Plays the person saying yes: the op is asked once, its request id is granted, and that id is the code that lets it run. */
export async function granted(control, run) {
  const refused = await run().then(() => null, error => error);
  control.grant(refused.details.id);
  return refused.details.id;
}
