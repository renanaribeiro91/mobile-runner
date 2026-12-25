import type { ReactElement } from 'react';

/** Which device it is and how its picture is. */
export function DeviceHead({ name, kind, hint, badge }: { name: string; kind: string; hint?: ReactElement | false; badge?: ReactElement | false }) {
  return <div className="device-head">
    <strong className="device-name" title={name}>{kind ? name.replace(/\s*\((?:iOS|Android)[^)]*\)\s*$/i, '') : name}</strong>
    <span className="device-kind" title={kind}>{kind}</span>
    <span className="device-head-end">{badge}{hint}</span>
  </div>;
}
