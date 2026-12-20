import { HapticStyle } from '../vite-env';
import { postNativeHaptic } from './macBridge';

const MIN_HAPTIC_GAP_MS = 28;
const STYLE_PRIORITY: Record<HapticStyle, number> = {
  selection: 1,
  light: 2,
  medium: 3,
};

let lastHapticTime = 0;
let lastHapticPriority = 0;

export function triggerHaptic(style: HapticStyle = 'selection'): void {
  const now = performance.now();
  const priority = STYLE_PRIORITY[style];
  if (now - lastHapticTime < MIN_HAPTIC_GAP_MS && priority <= lastHapticPriority) {
    return;
  }
  lastHapticTime = now;
  lastHapticPriority = priority;
  postNativeHaptic(style);
}
