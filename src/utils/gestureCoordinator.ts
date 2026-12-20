export type GestureOwner = 'top-note' | 'row-swipe' | 'color-picker' | null;

type CloseCallback = (exceptId?: string) => void;

const closeSwipeSubscribers = new Set<CloseCallback>();
const closeColorSubscribers = new Set<CloseCallback>();

export const gestureState = {
  owner: null as GestureOwner,
  colorPickerTaskId: null as string | null,
  swipeRowId: null as string | null,
  swipeDeleted: false,
  swipeLastTime: 0,
  swipeCooldownUntil: 0,
  topNotePulling: false,
};

export function claimColorPicker(taskId: string): void {
  gestureState.colorPickerTaskId = taskId;
  gestureState.owner = 'color-picker';
  closeColorSubscribers.forEach((cb) => cb(taskId));
}

export function releaseColorPicker(taskId: string): void {
  if (gestureState.colorPickerTaskId === taskId) {
    gestureState.colorPickerTaskId = null;
    if (gestureState.owner === 'color-picker') {
      gestureState.owner = null;
    }
  }
}

export function isAnyColorPickerOpen(): boolean {
  return gestureState.colorPickerTaskId !== null;
}

export function subscribeCloseColorPickers(cb: CloseCallback): () => void {
  closeColorSubscribers.add(cb);
  return () => closeColorSubscribers.delete(cb);
}

export function notifyCloseOtherSwipes(exceptId?: string): void {
  closeSwipeSubscribers.forEach((cb) => cb(exceptId));
}

export function subscribeCloseSwipes(cb: CloseCallback): () => void {
  closeSwipeSubscribers.add(cb);
  return () => closeSwipeSubscribers.delete(cb);
}

export function markSwipeDeleted(cooldownMs = 360): void {
  gestureState.swipeDeleted = true;
  gestureState.swipeCooldownUntil = performance.now() + cooldownMs;
}

export function updateHorizontalWheelLock(now: number): boolean {
  if (gestureState.swipeDeleted) {
    if (now < gestureState.swipeCooldownUntil) {
      return false;
    }
    gestureState.swipeDeleted = false;
    gestureState.swipeRowId = null;
    gestureState.swipeLastTime = now;
    return true;
  }
  if (now - gestureState.swipeLastTime >= 160) {
    gestureState.swipeRowId = null;
  }
  gestureState.swipeLastTime = now;
  return true;
}

export function setTopNotePulling(active: boolean): void {
  gestureState.topNotePulling = active;
  if (active) {
    gestureState.owner = 'top-note';
  } else if (gestureState.owner === 'top-note') {
    gestureState.owner = null;
  }
}
