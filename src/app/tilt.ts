import type { Instrument } from '../instrument/instrument.ts';

export function createTiltController(ui: Instrument) {
  // The browser owns permission for location and motion sensors.
  let orientationOrigin: { beta: number; gamma: number } | null = null;
  function orientation(e: DeviceOrientationEvent) {
    if (e.beta == null || e.gamma == null) return;
    orientationOrigin ??= { beta: e.beta, gamma: e.gamma };
    ui.tilt((e.gamma - orientationOrigin.gamma) / 28, (e.beta - orientationOrigin.beta) / 28);
  }
  let motion = false;
  let requesting = false;
  return async function toggleTilt() {
    if (requesting) return;
    if (motion) {
      motion = false;
      window.removeEventListener('deviceorientation', orientation);
      ui.setTilt(false);
      return;
    }
    const C = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<string>;
    };
    if (!C) {
      ui.error('TILT NOT SUPPORTED');
      return;
    }
    requesting = true;
    try {
      if (C.requestPermission && (await C.requestPermission()) !== 'granted') {
        ui.error('MOTION PERMISSION DENIED');
        return;
      }
      orientationOrigin = null;
      window.addEventListener('deviceorientation', orientation);
      motion = true;
      ui.setTilt(true);
    } catch {
      ui.error('MOTION PERMISSION UNAVAILABLE');
    } finally {
      requesting = false;
    }
  };
}
