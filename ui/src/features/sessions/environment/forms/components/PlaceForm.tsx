import { useEffect, useState } from 'react';
import { ENVIRONMENT_FIELDS } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';
import { invoke } from '../../../../../shared/runner/model/runner';
import { lastPlace } from '../../panel/model/environment-memory';
import type { Place } from '../../panel/types/environment-memory.types';
import type { Environment } from '../../panel/hooks/use-environment';

/** A pasted "lat, long" pair (as maps copy it) fills both fields. */
function pastedPlace(text: string) {
  const [latitude, longitude, ...rest] = text.split(',').map(part => part.trim());
  return rest.length === 0 && longitude !== undefined && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)) && latitude !== '' && longitude !== '' ? { latitude, longitude } : null;
}

/** Where the device says it is. The fields start where it already is when it can say (never a made-up place); otherwise they start empty with the reason. */
export function PlaceForm({ sessionId, environment: { available, busy, run } }: { sessionId: string; environment: Environment }) {
  const [place, setPlace] = useState<Place>(() => lastPlace.get(sessionId) ?? { latitude: '', longitude: '' });
  const [placeHint, setPlaceHint] = useState('');
  useEffect(() => {
    if (lastPlace.has(sessionId)) return;
    let live = true;
    invoke('device.location', { sessionId }).then(value => {
      if (!live) return;
      const found = value as { latitude?: number; longitude?: number; reason?: string };
      if (typeof found.latitude === 'number' && typeof found.longitude === 'number') setPlace(current => current.latitude || current.longitude ? current : { latitude: String(found.latitude), longitude: String(found.longitude) });
      else setPlaceHint(found.reason ?? '');
    }, () => {});
    return () => { live = false; };
  }, [sessionId]);
  const latitude = Number(place.latitude), longitude = Number(place.longitude);
  const placeValid = place.latitude.trim() !== '' && place.longitude.trim() !== '' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  const apply = () => { lastPlace.set(sessionId, place); return run(ENVIRONMENT_FIELDS.place, { params: { latitude, longitude }, said: 'Localização aplicada' }); };
  return <form className="env-row" onSubmit={event => { event.preventDefault(); if (placeValid) void apply(); }}><span className="env-label">Local</span>
  <div className="env-field env-place"><input type="number" inputMode="decimal" step="any" min={-90} max={90} aria-label="Latitude" placeholder="Latitude" value={place.latitude} onPaste={event => { const pair = pastedPlace(event.clipboardData.getData('text')); if (pair) { event.preventDefault(); setPlace(pair); } }} onChange={event => setPlace(current => ({ ...current, latitude: event.target.value }))} />
    <input type="number" inputMode="decimal" step="any" min={-180} max={180} aria-label="Longitude" placeholder="Longitude" value={place.longitude} onChange={event => setPlace(current => ({ ...current, longitude: event.target.value }))} />
    <fieldset className="env-seg"><legend className="sr-only">Ação do local</legend>
      <button type="submit" className="env-action" disabled={busy || !placeValid}>Aplicar</button>
      {available(ENVIRONMENT_FIELDS.unplace) && <button type="button" className="env-action" disabled={busy} onClick={() => void run(ENVIRONMENT_FIELDS.unplace, { said: 'Localização removida' })}>Remover</button>}</fieldset></div>{placeHint && !place.latitude && !place.longitude && <p className="hint env-place-hint">{placeHint}</p>}</form>;
}
