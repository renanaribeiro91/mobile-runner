import { messageFor } from '../../../../shared/runner/model/runner-error';
import { MAX_PIXELS } from '../constants/use-live-screen.constants.ts';
import type { ScreenEvent, Size } from '../types/use-live-screen.types';

export const validSize = (event: ScreenEvent): event is ScreenEvent & Size => [event.width, event.height].every(value => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_PIXELS);
export const endReason = (event: ScreenEvent) => event.reason ? `${messageFor(event.reason)}${event.detail ? ` Motivo: ${event.detail}.` : ''}` : 'A transmissão da tela terminou. Selecione Reconectar para continuar.';
