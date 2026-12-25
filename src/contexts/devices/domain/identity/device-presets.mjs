// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import catalog from '../../../../contracts/device-presets.json' with { type: 'json' };

/** @typedef {{ id: string, name: string, group: string, width: number, height: number, dpr: number, mobile: boolean, touch: boolean, userAgent: string }} DevicePreset */

/** The devices the browser session can pretend to be: one file, `src/contracts/device-presets.json`. @type {DevicePreset[]} */
export const DEVICE_PRESETS = catalog.devices;

/**
 * What the browser needs to look like a device: the preset's values with whatever the caller said on top.
 * @param {{ preset?: string, width?: number, height?: number, deviceScaleFactor?: number, mobile?: boolean, touch?: boolean, userAgent?: string, scale?: number }} params
 */
export function viewportOf(params) {
  const preset = params.preset === undefined ? undefined : DEVICE_PRESETS.find(item => item.id === params.preset);
  if (params.preset !== undefined && !preset) throw new RunnerError('ARGUMENT_INVALID', { reason: `Aparelho desconhecido: ${params.preset}. Ids: ${DEVICE_PRESETS.map(item => item.id).join(', ')}.` });
  const width = params.width ?? preset?.width;
  const height = params.height ?? preset?.height;
  if (width === undefined || height === undefined) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga preset ou width e height.' });
  return { width, height, deviceScaleFactor: params.deviceScaleFactor ?? preset?.dpr ?? 1, mobile: params.mobile ?? preset?.mobile ?? false,
    touch: params.touch ?? preset?.touch ?? false, userAgent: params.userAgent ?? preset?.userAgent, scale: params.scale ?? 1 };
}
