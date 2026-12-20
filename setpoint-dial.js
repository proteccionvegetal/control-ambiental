export const DIAL_START = 212;
export const DIAL_SWEEP = 296;

export function dialFraction(x, y) {
  const degrees = (Math.atan2(x, -y) * 180 / Math.PI + 360 - DIAL_START) % 360;
  if (degrees <= DIAL_SWEEP) return degrees / DIAL_SWEEP;
  return degrees - DIAL_SWEEP < 360 - degrees ? 1 : 0;
}

export function dialValue(x, y, min, max, step) {
  const raw = min + (max - min) * dialFraction(x, y);
  return Number(Math.max(min, Math.min(max, min + Math.round((raw - min) / step + 1e-9) * step)).toFixed(8));
}
