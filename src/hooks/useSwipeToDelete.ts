import { useCallback, useEffect, useRef, useState, RefObject } from 'react';
import { triggerHaptic } from '../utils/haptics';
import {
  gestureState,
  isAnyColorPickerOpen,
  markSwipeDeleted,
  notifyCloseOtherSwipes,
  subscribeCloseSwipes,
  updateHorizontalWheelLock,
} from '../utils/gestureCoordinator';

interface UseSwipeToDeleteOptions {
  taskId: string;
  rowWrapRef: RefObject<HTMLDivElement>;
  isRTL: boolean;
  disabled: boolean;
  onDelete: () => void;
}

const REVEAL_DETENT_PX = 46;
const SNAP_OPEN_PX = 76;
const FULL_DELETE_FROM_OPEN_PX = 132;
const FULL_DELETE_FROM_CLOSED_PX = 196;

export function useSwipeToDelete({
  taskId,
  rowWrapRef,
  isRTL,
  disabled,
  onDelete,
}: UseSwipeToDeleteOptions) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isSwipeDragging, setIsSwipeDragging] = useState(false);

  const swipeOffsetRef = useRef(0);
  const swipeOpenRef = useRef(false);
  const swipeStartOpenRef = useRef(false);
  const swipeDeletingRef = useRef(false);
  const swipeTimerRef = useRef<number | null>(null);

  const isRTLRef = useRef(isRTL);
  const disabledRef = useRef(disabled);
  const onDeleteRef = useRef(onDelete);
  isRTLRef.current = isRTL;
  disabledRef.current = disabled;
  onDeleteRef.current = onDelete;

  const clearTimer = useCallback(() => {
    if (swipeTimerRef.current !== null) {
      window.clearTimeout(swipeTimerRef.current);
      swipeTimerRef.current = null;
    }
  }, []);

  const closeSwipe = useCallback(() => {
    clearTimer();
    swipeOffsetRef.current = 0;
    swipeOpenRef.current = false;
    swipeStartOpenRef.current = false;
    setIsSwipeDragging(false);
    setSwipeOffset(0);
    if (gestureState.swipeRowId === taskId) {
      gestureState.swipeRowId = null;
    }
  }, [clearTimer, taskId]);

  const triggerRowDelete = useCallback(() => {
    if (swipeDeletingRef.current) return;
    swipeDeletingRef.current = true;
    clearTimer();
    markSwipeDeleted(360);
    triggerHaptic('medium');
    const fullW = rowWrapRef.current ? rowWrapRef.current.clientWidth : 380;
    swipeOffsetRef.current = fullW;
    setIsSwipeDragging(false);
    setSwipeOffset(fullW);
    onDeleteRef.current();
  }, [clearTimer, rowWrapRef]);

  // Reset swipe if row becomes disabled mid-gesture (e.g. color picker opened / drag / completing)
  useEffect(() => {
    if (disabled && swipeOffsetRef.current > 0 && !swipeDeletingRef.current) {
      closeSwipe();
    }
  }, [closeSwipe, disabled]);

  // Bind row wheel listener ONCE per row mount (never drops swipeTimerRef on state churn)
  useEffect(() => {
    const el = rowWrapRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (
        e.ctrlKey ||
        disabledRef.current ||
        swipeDeletingRef.current ||
        isAnyColorPickerOpen() ||
        gestureState.topNotePulling
      ) {
        return;
      }
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.15 || Math.abs(e.deltaX) < 0.5) {
        return;
      }

      // Let focused overflowing inputs scroll horizontally instead of triggering row swipe
      const target = e.target;
      if (
        swipeOffsetRef.current === 0 &&
        target instanceof HTMLInputElement &&
        document.activeElement === target &&
        target.scrollWidth > target.clientWidth + 1
      ) {
        return;
      }

      const dirSign = isRTLRef.current ? -1 : 1;
      const signedDelta = e.deltaX * dirSign;

      // Do not hijack lock or state when swiping in the closing direction on an already closed row
      if (swipeOffsetRef.current === 0 && signedDelta <= 0) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const now = performance.now();
      if (!updateHorizontalWheelLock(now)) return;

      if (!gestureState.swipeRowId) {
        gestureState.swipeRowId = taskId;
      } else if (gestureState.swipeRowId !== taskId) {
        return;
      }

      if (swipeOffsetRef.current === 0 && signedDelta > 0) {
        swipeStartOpenRef.current = false;
        notifyCloseOtherSwipes(taskId);
      }

      // Closing uses crisp 0.85 gain; pushing past 76px from closed has firmer elastic resistance
      const gain =
        signedDelta < 0
          ? 0.85
          : swipeOffsetRef.current < SNAP_OPEN_PX
            ? 0.85
            : swipeStartOpenRef.current
              ? 0.58
              : 0.32;

      const next = Math.max(0, Math.min(240, swipeOffsetRef.current + signedDelta * gain));
      const fullThresh = swipeStartOpenRef.current
        ? FULL_DELETE_FROM_OPEN_PX
        : FULL_DELETE_FROM_CLOSED_PX;

      if (next >= fullThresh && signedDelta > 0) {
        triggerRowDelete();
        return;
      }

      if (!swipeOpenRef.current && next >= REVEAL_DETENT_PX) {
        swipeOpenRef.current = true;
        triggerHaptic('light');
      } else if (swipeOpenRef.current && next < 30) {
        swipeOpenRef.current = false;
        triggerHaptic('selection');
      }

      if (next === 0) {
        swipeStartOpenRef.current = false;
      }

      swipeOffsetRef.current = next;
      setIsSwipeDragging(true);
      setSwipeOffset(next);

      clearTimer();
      swipeTimerRef.current = window.setTimeout(() => {
        if (swipeDeletingRef.current) return;
        setIsSwipeDragging(false);
        if (swipeOpenRef.current) {
          swipeStartOpenRef.current = true;
          swipeOffsetRef.current = SNAP_OPEN_PX;
          setSwipeOffset(SNAP_OPEN_PX);
        } else {
          swipeStartOpenRef.current = false;
          swipeOffsetRef.current = 0;
          setSwipeOffset(0);
          if (gestureState.swipeRowId === taskId) {
            gestureState.swipeRowId = null;
          }
        }
      }, 110);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    const unsubOther = subscribeCloseSwipes((exceptId) => {
      if (exceptId !== taskId && swipeOffsetRef.current > 0) {
        closeSwipe();
      }
    });

    return () => {
      el.removeEventListener('wheel', handleWheel);
      unsubOther();
      clearTimer();
    };
  }, [clearTimer, closeSwipe, rowWrapRef, taskId, triggerRowDelete]);

  // Attach global click-outside / Escape listeners ONLY while this row is actually swiped open
  const isSwipedOpen = swipeOffset > 0;
  useEffect(() => {
    if (!isSwipedOpen) return;

    const onDown = (ev: MouseEvent) => {
      if (rowWrapRef.current && !rowWrapRef.current.contains(ev.target as Node)) {
        closeSwipe();
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        closeSwipe();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [closeSwipe, isSwipedOpen, rowWrapRef]);

  return {
    swipeOffset,
    isSwipeDragging,
    isSwipeDeletingRef: swipeDeletingRef,
    closeSwipe,
    triggerRowDelete,
  };
}
