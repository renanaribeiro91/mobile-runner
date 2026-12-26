/** A pasted "lat, long" pair (as maps copy it) fills both fields. */
export function pastedPlace(text: string) {
  const [latitude, longitude, ...rest] = text.split(',').map(part => part.trim());
  return rest.length === 0 && longitude !== undefined && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && latitude !== '' && longitude !== '' ? { latitude, longitude } : null;
}
