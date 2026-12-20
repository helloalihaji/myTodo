import { useEffect, useRef, useState, useCallback, RefObject } from 'react';
import { triggerHaptic } from '../utils/haptics';
import {
  gestureState,
  isAnyColorPickerOpen,
  setTopNotePulling,
} from '../utils/gestureCoordinator';
import useTaskStore from '../store';

type TopNotePhase = 'locked' | 'pulling-open' | 'open' | 'pulling-close';

export const TOP_NOTE_LAYOUT = {
  TOP_SAFE_PX: 36,
  MIN_WRITING_PX: 120,
  BOTTOM_BREATH_PX: 16,
  LOCKED_TODO_PAD_TOP: 40,
  OPEN_TODO_PAD_TOP: 12,
} as const;

const OPEN_THRESHOLD_PX = 46;
const CLOSE_THRESHOLD_PX = 42;
const STREAM_GAP_MS = 110;
const MAX_SINGLE_WHEEL_STEP = 36;
const SPRING_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const normalizeDeltaY = (e: WheelEvent): number => {
  if (e.deltaMode === 1) return e.deltaY * 24;
  if (e.deltaMode === 2) return e.deltaY * window.innerHeight;
  return e.deltaY;
};

const clampWheelDelta = (dy: number): number =>
  Math.sign(dy) * Math.min(Math.abs(dy), MAX_SINGLE_WHEEL_STEP);

const mapPullToVisualHeight = (rawPull: number, targetHeight: number): number => {
  if (rawPull <= 0) return 0;
  const scaled = rawPull * 0.85;
  if (scaled <= targetHeight) return scaled;
  const extra = scaled - targetHeight;
  return targetHeight + 30 * (1 - Math.exp(-extra / 68));
};

interface UseTopNoteGestureOptions {
  pageScrollRef: RefObject<HTMLDivElement>;
  todoSectionRef: RefObject<HTMLDivElement>;
  drawerRef: RefObject<HTMLDivElement>;
  mirrorWrapRef: RefObject<HTMLDivElement>;
  contentRef: RefObject<HTMLDivElement>;
  pillRef: RefObject<HTMLSpanElement>;
  pillButtonRef: RefObject<HTMLButtonElement>;
  textareaRef: RefObject<HTMLTextAreaElement>;
  isDraggingAny: boolean;
  hasNoteContent: boolean;
  onOpenStateChange?: (isOpen: boolean) => void;
}

export function useTopNoteGesture({
  pageScrollRef,
  todoSectionRef,
  drawerRef,
  mirrorWrapRef,
  contentRef,
  pillRef,
  pillButtonRef,
  textareaRef,
  isDraggingAny,
  hasNoteContent,
  onOpenStateChange,
}: UseTopNoteGestureOptions) {
  const [isOpen, setIsOpen] = useState(false);

  const phaseRef = useRef<TopNotePhase>('locked');
  const openAccumRef = useRef(0);
  const closeAccumRef = useRef(0);
  const overscrollAccumRef = useRef(0);
  const crossedOpenDetentRef = useRef(false);
  const crossedCloseDetentRef = useRef(false);
  const openedFromTopRef = useRef(true);
  const savedTodoScrollTopRef = useRef(0);

  const fullNoteHeightRef = useRef(
    TOP_NOTE_LAYOUT.TOP_SAFE_PX + TOP_NOTE_LAYOUT.MIN_WRITING_PX + TOP_NOTE_LAYOUT.BOTTOM_BREATH_PX
  );
  const lastAppliedShortHeightRef = useRef(0);

  const isDraggingAnyRef = useRef(isDraggingAny);
  const hasNoteContentRef = useRef(hasNoteContent);
  const onOpenStateChangeRef = useRef(onOpenStateChange);
  const previousActiveElRef = useRef<HTMLElement | null>(null);

  const idleTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const focusRafRef = useRef<number | null>(null);
  const frameRafRef = useRef<number | null>(null);
  const pendingFrameRef = useRef<{
    heightPx: number;
    targetHeight: number;
    pillMode: 'locked' | 'pulling' | 'open';
    pillPull: number;
    pillDetent: boolean;
  } | null>(null);

  // Continuous-stream inertia tracking
  const todoBoundaryBlockedRef = useRef(false);
  const todoBoundaryLastTimeRef = useRef(0);
  const todoBoundaryPrevAbsDyRef = useRef(0);

  const absorbClosingTailRef = useRef(false);
  const absorbClosingLastRef = useRef(0);
  const absorbClosingPrevAbsDyRef = useRef(0);

  const absorbOpeningTailRef = useRef(false);
  const absorbOpeningLastRef = useRef(0);
  const absorbOpeningPrevAbsDyRef = useRef(0);

  const openCooldownUntilRef = useRef(0);

  isDraggingAnyRef.current = isDraggingAny;
  hasNoteContentRef.current = hasNoteContent;
  onOpenStateChangeRef.current = onOpenStateChange;

  const getViewportHeight = useCallback(() => {
    return pageScrollRef.current?.clientHeight || window.innerHeight;
  }, [pageScrollRef]);

  const measureFullNoteHeight = useCallback(() => {
    const contentH = mirrorWrapRef.current?.offsetHeight || TOP_NOTE_LAYOUT.MIN_WRITING_PX;
    const total =
      TOP_NOTE_LAYOUT.TOP_SAFE_PX +
      Math.max(TOP_NOTE_LAYOUT.MIN_WRITING_PX, contentH) +
      TOP_NOTE_LAYOUT.BOTTOM_BREATH_PX;
    fullNoteHeightRef.current = total;
    return total;
  }, [mirrorWrapRef]);

  const getPullVisualTarget = useCallback(() => {
    const fullH = measureFullNoteHeight();
    return Math.min(fullH, getViewportHeight());
  }, [getViewportHeight, measureFullNoteHeight]);

  const isTallNote = useCallback(() => {
    const fullH = fullNoteHeightRef.current;
    return fullH > getViewportHeight() - 96;
  }, [getViewportHeight]);

  const applyPillVisual = useCallback(
    (mode: 'locked' | 'pulling' | 'open', pullHeight = 0, detent = false) => {
      const pill = pillRef.current;
      if (!pill) return;

      const reduced = prefersReducedMotion();
      if (mode === 'pulling') {
        const ratio = Math.max(0, Math.min(1, pullHeight / OPEN_THRESHOLD_PX));
        const scaleX = 0.7 + ratio * 0.9 + (detent ? 0.16 : 0);
        const scaleY = detent ? 1.18 : 1;
        const opacity = 0.18 + ratio * 0.65;
        pill.style.transition = reduced
          ? 'none'
          : 'background-color 140ms ease, opacity 80ms linear';
        pill.style.transform = `scale3d(${scaleX.toFixed(3)}, ${scaleY}, 1)`;
        pill.style.opacity = `${opacity.toFixed(3)}`;
        pill.dataset.detent = detent ? 'true' : 'false';
      } else if (mode === 'open') {
        pill.style.transition = reduced
          ? 'none'
          : `transform 260ms ${SPRING_EASING}, opacity 200ms ease, background-color 180ms ease`;
        pill.style.transform = 'scale3d(1, 1, 1)';
        pill.style.opacity = '0.32';
        pill.dataset.detent = 'false';
      } else {
        pill.style.transition = reduced
          ? 'none'
          : `transform 240ms ${SPRING_EASING}, opacity 200ms ease, background-color 180ms ease`;
        pill.style.transform = hasNoteContentRef.current ? 'scale3d(0.85, 1, 1)' : 'scale3d(0.65, 1, 1)';
        pill.style.opacity = hasNoteContentRef.current ? '0.32' : '0';
        pill.dataset.detent = 'false';
      }
    },
    [pillRef]
  );

  const applyFrame = useCallback(
    (heightPx: number, targetHeight: number, animated: boolean, durationMs = 300) => {
      const dur = prefersReducedMotion() ? 0 : durationMs;
      const useAnim = animated && dur > 0;
      const safeTarget = Math.max(1, targetHeight);
      const progress = Math.max(0, Math.min(1, heightPx / safeTarget));
      const overscroll = Math.max(0, heightPx - safeTarget);

      const drawer = drawerRef.current;
      if (drawer) {
        drawer.style.transition = useAnim ? `height ${dur}ms ${SPRING_EASING}` : 'none';
        drawer.style.height = `${Math.max(0, Math.round(heightPx * 10) / 10)}px`;
      }

      const todo = todoSectionRef.current;
      if (todo) {
        const padSpan = TOP_NOTE_LAYOUT.LOCKED_TODO_PAD_TOP - TOP_NOTE_LAYOUT.OPEN_TODO_PAD_TOP;
        const padTop = Math.round((TOP_NOTE_LAYOUT.LOCKED_TODO_PAD_TOP - progress * padSpan) * 10) / 10;
        todo.style.transition = useAnim
          ? `padding-top ${dur}ms ${SPRING_EASING}, opacity 220ms ease`
          : 'opacity 220ms ease';
        todo.style.paddingTop = `${padTop}px`;
      }

      const content = contentRef.current;
      if (content) {
        const easedOpacity = Math.pow(progress, 0.85);
        const translateY = (1 - progress) * -10 + overscroll * 0.16;
        const scale = 0.985 + progress * 0.015;
        const fadeDur = Math.round(dur * 0.82);
        content.style.transition = useAnim
          ? `transform ${dur}ms ${SPRING_EASING}, opacity ${fadeDur}ms ease-out`
          : 'none';
        content.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        content.style.opacity = `${easedOpacity.toFixed(3)}`;
      }
    },
    [contentRef, drawerRef, todoSectionRef]
  );

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const cancelPendingFrame = useCallback(() => {
    if (frameRafRef.current !== null) {
      window.cancelAnimationFrame(frameRafRef.current);
      frameRafRef.current = null;
    }
    pendingFrameRef.current = null;
  }, []);

  const scheduleInteractiveFrame = useCallback(
    (
      heightPx: number,
      targetHeight: number,
      pillMode: 'locked' | 'pulling' | 'open',
      pillPull = 0,
      pillDetent = false
    ) => {
      pendingFrameRef.current = { heightPx, targetHeight, pillMode, pillPull, pillDetent };
      if (frameRafRef.current !== null) return;
      frameRafRef.current = window.requestAnimationFrame(() => {
        frameRafRef.current = null;
        const p = pendingFrameRef.current;
        pendingFrameRef.current = null;
        if (!p) return;
        applyFrame(p.heightPx, p.targetHeight, false);
        applyPillVisual(p.pillMode, p.pillPull, p.pillDetent);
      });
    },
    [applyFrame, applyPillVisual]
  );

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const cancelFocusRaf = useCallback(() => {
    if (focusRafRef.current !== null) {
      window.cancelAnimationFrame(focusRafRef.current);
      focusRafRef.current = null;
    }
  }, []);

  const snapOpen = useCallback(
    (opts?: {
      focus?: boolean;
      withFeedback?: boolean;
      absorbTail?: boolean;
      fromTop?: boolean;
    }) => {
      clearIdleTimer();
      clearSettleTimer();
      cancelPendingFrame();
      cancelFocusRaf();

      const wasAlreadyDetentedOrOpen =
        phaseRef.current === 'open' || crossedOpenDetentRef.current;

      if (phaseRef.current === 'locked') {
        const active = document.activeElement;
        previousActiveElRef.current = active instanceof HTMLElement ? active : null;
        savedTodoScrollTopRef.current = pageScrollRef.current?.scrollTop ?? 0;
      }
      if (typeof opts?.fromTop === 'boolean') {
        openedFromTopRef.current = opts.fromTop;
      }

      if (pageScrollRef.current && pageScrollRef.current.scrollTop !== 0) {
        pageScrollRef.current.scrollTop = 0;
      }

      const now = performance.now();
      phaseRef.current = 'open';
      setTopNotePulling(false);
      openAccumRef.current = 0;
      closeAccumRef.current = 0;
      overscrollAccumRef.current = 0;
      crossedOpenDetentRef.current = false;
      crossedCloseDetentRef.current = false;
      absorbClosingTailRef.current = false;

      if (opts?.absorbTail) {
        absorbOpeningTailRef.current = true;
        absorbOpeningLastRef.current = now;
        absorbOpeningPrevAbsDyRef.current = 0;
      }

      const fullH = measureFullNoteHeight();
      const animTarget = Math.min(fullH, getViewportHeight());
      lastAppliedShortHeightRef.current = animTarget;

      applyFrame(animTarget, animTarget, true, 320);
      applyPillVisual('open');
      setIsOpen(true);
      onOpenStateChangeRef.current?.(true);

      // After smooth open settles, release tall note height to natural unbounded auto height
      const settleMs = prefersReducedMotion() ? 0 : 330;
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        if (phaseRef.current !== 'open' || overscrollAccumRef.current > 0) return;
        const drawer = drawerRef.current;
        if (!drawer) return;
        const latestFull = measureFullNoteHeight();
        if (latestFull > getViewportHeight() - 96) {
          drawer.style.transition = 'none';
          drawer.style.height = 'auto';
        }
      }, settleMs);

      if (opts?.withFeedback && !wasAlreadyDetentedOrOpen) {
        triggerHaptic('medium');
      }

      if (opts?.focus !== false) {
        const st = useTaskStore.getState();
        if (!st.isPrivacyMode || st.isPrivacyRevealedAll) {
          focusRafRef.current = window.requestAnimationFrame(() => {
            focusRafRef.current = null;
            if (phaseRef.current !== 'open') return;
            const el = textareaRef.current;
            if (!el) return;
            el.focus({ preventScroll: true });
            const len = el.value.length;
            el.setSelectionRange(len, len);
          });
        }
      }
    },
    [
      applyFrame,
      applyPillVisual,
      cancelFocusRaf,
      cancelPendingFrame,
      clearIdleTimer,
      clearSettleTimer,
      drawerRef,
      getViewportHeight,
      measureFullNoteHeight,
      pageScrollRef,
      textareaRef,
    ]
  );

  const lockInstantlyFromScroll = useCallback(() => {
    clearIdleTimer();
    clearSettleTimer();
    cancelPendingFrame();
    cancelFocusRaf();

    const now = performance.now();
    phaseRef.current = 'locked';
    setTopNotePulling(false);
    openAccumRef.current = 0;
    closeAccumRef.current = 0;
    overscrollAccumRef.current = 0;
    crossedOpenDetentRef.current = false;
    crossedCloseDetentRef.current = false;
    absorbOpeningTailRef.current = false;
    lastAppliedShortHeightRef.current = 0;

    applyFrame(0, Math.max(1, fullNoteHeightRef.current), false);
    applyPillVisual('locked');

    if (pageScrollRef.current) {
      pageScrollRef.current.scrollTop = 0;
    }
    if (document.activeElement === textareaRef.current) {
      textareaRef.current?.blur();
    }

    openCooldownUntilRef.current = now + 240;
    absorbClosingTailRef.current = true;
    absorbClosingLastRef.current = now;
    absorbClosingPrevAbsDyRef.current = 0;

    triggerHaptic('light');
    setIsOpen(false);
    onOpenStateChangeRef.current?.(false);
  }, [
    applyFrame,
    applyPillVisual,
    cancelFocusRaf,
    cancelPendingFrame,
    clearIdleTimer,
    clearSettleTimer,
    pageScrollRef,
    textareaRef,
  ]);

  const snapClose = useCallback(
    (opts?: {
      silent?: boolean;
      withHaptic?: boolean;
      absorbTail?: boolean;
      restoreFocus?: boolean;
    }) => {
      clearIdleTimer();
      clearSettleTimer();
      cancelPendingFrame();
      cancelFocusRaf();

      const now = performance.now();
      const wasActiveOpen = phaseRef.current === 'open' || phaseRef.current === 'pulling-close';
      const wasDetentedClose = crossedCloseDetentRef.current;

      // If closing a scrolled tall note via Escape/pill, collapse only the currently visible slice (0px jump)
      const drawer = drawerRef.current;
      const pageScroll = pageScrollRef.current;
      let startTarget = Math.min(fullNoteHeightRef.current, getViewportHeight());
      if (wasActiveOpen && drawer && pageScroll) {
        const actualDrawerH = drawer.offsetHeight || fullNoteHeightRef.current;
        const scrolled = pageScroll.scrollTop;
        if (scrolled > 0 || drawer.style.height === 'auto') {
          const visibleSlice = Math.max(0, Math.min(getViewportHeight(), actualDrawerH - scrolled));
          drawer.style.transition = 'none';
          drawer.style.height = `${visibleSlice}px`;
          pageScroll.scrollTop = 0;
          void drawer.offsetHeight; // commit starting slice before animating to 0
          startTarget = Math.max(1, visibleSlice);
        }
      }

      phaseRef.current = 'locked';
      setTopNotePulling(false);
      openAccumRef.current = 0;
      closeAccumRef.current = 0;
      overscrollAccumRef.current = 0;
      crossedOpenDetentRef.current = false;
      crossedCloseDetentRef.current = false;
      absorbOpeningTailRef.current = false;
      lastAppliedShortHeightRef.current = 0;

      applyFrame(0, startTarget, true, 240);
      applyPillVisual('locked');
      setIsOpen(false);
      onOpenStateChangeRef.current?.(false);

      if (wasActiveOpen) {
        const noteWasFocused = document.activeElement === textareaRef.current;
        if (noteWasFocused) {
          textareaRef.current?.blur();
        }
        if (pageScroll) {
          pageScroll.scrollTop = openedFromTopRef.current ? 0 : savedTodoScrollTopRef.current;
        }
        openCooldownUntilRef.current = now + 220;
        if (opts?.absorbTail) {
          absorbClosingTailRef.current = true;
          absorbClosingLastRef.current = now;
          absorbClosingPrevAbsDyRef.current = 0;
        }
        if (!opts?.silent && !wasDetentedClose) {
          if (opts?.withHaptic !== false) {
            triggerHaptic('light');
          }
        }
        if (opts?.restoreFocus && noteWasFocused) {
          const prev = previousActiveElRef.current;
          if (prev && prev.isConnected && prev !== textareaRef.current) {
            prev.focus({ preventScroll: true });
          } else {
            pillButtonRef.current?.focus({ preventScroll: true });
          }
        }
      }
    },
    [
      applyFrame,
      applyPillVisual,
      cancelFocusRaf,
      cancelPendingFrame,
      clearIdleTimer,
      clearSettleTimer,
      drawerRef,
      getViewportHeight,
      pageScrollRef,
      pillButtonRef,
      textareaRef,
    ]
  );

  useEffect(() => {
    const target = getPullVisualTarget();
    applyFrame(0, target, false);
    applyPillVisual('locked');
    return () => {
      cancelPendingFrame();
      cancelFocusRaf();
      clearIdleTimer();
      clearSettleTimer();
      setTopNotePulling(false);
    };
  }, [
    applyFrame,
    applyPillVisual,
    cancelFocusRaf,
    cancelPendingFrame,
    clearIdleTimer,
    clearSettleTimer,
    getPullVisualTarget,
  ]);

  useEffect(() => {
    if (phaseRef.current === 'locked') {
      applyPillVisual('locked');
    }
  }, [hasNoteContent, applyPillVisual]);

  // Smooth auto-grow as user types: eased while short, natural unbounded 'auto' once taller than viewport
  useEffect(() => {
    const syncOpenHeight = (animated: boolean) => {
      const fullH = measureFullNoteHeight();
      if (phaseRef.current !== 'open' || overscrollAccumRef.current !== 0) return;
      const drawer = drawerRef.current;
      if (!drawer) return;

      const tall = fullH > getViewportHeight() - 96;
      if (tall) {
        if (drawer.style.height !== 'auto') {
          drawer.style.transition = 'none';
          drawer.style.height = 'auto';
        }
        lastAppliedShortHeightRef.current = fullH;
        return;
      }

      if (Math.abs(fullH - lastAppliedShortHeightRef.current) < 0.5 && drawer.style.height !== 'auto') {
        return;
      }
      lastAppliedShortHeightRef.current = fullH;
      const dur = animated && !prefersReducedMotion() ? 150 : 0;
      drawer.style.transition = dur > 0 ? `height ${dur}ms ${SPRING_EASING}` : 'none';
      drawer.style.height = `${Math.round(fullH * 10) / 10}px`;
    };

    const mirrorEl = mirrorWrapRef.current;
    let observer: ResizeObserver | null = null;
    if (mirrorEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => syncOpenHeight(true));
      observer.observe(mirrorEl);
    }
    const handleResize = () => syncOpenHeight(false);
    window.addEventListener('resize', handleResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [drawerRef, getViewportHeight, measureFullNoteHeight, mirrorWrapRef]);

  // Unified page scroll listener: magnetically locks onto the todo list once a tall note scrolls off the top
  useEffect(() => {
    const pageScroll = pageScrollRef.current;
    if (!pageScroll) return;

    const handleScroll = () => {
      if (phaseRef.current !== 'open') return;
      if (!isTallNote()) return;

      const drawerH = drawerRef.current?.offsetHeight || fullNoteHeightRef.current;
      const snapY = Math.max(
        1,
        drawerH + TOP_NOTE_LAYOUT.OPEN_TODO_PAD_TOP - TOP_NOTE_LAYOUT.LOCKED_TODO_PAD_TOP
      );
      if (pageScroll.scrollTop >= snapY) {
        lockInstantlyFromScroll();
      }
    };

    pageScroll.addEventListener('scroll', handleScroll, { passive: true });
    return () => pageScroll.removeEventListener('scroll', handleScroll);
  }, [drawerRef, isTallNote, lockInstantlyFromScroll, pageScrollRef]);

  useEffect(() => {
    const isContinuingStream = (
      now: number,
      lastTime: number,
      absDy: number,
      prevAbsDy: number
    ): boolean => {
      if (now - lastTime >= STREAM_GAP_MS) return false;
      if (prevAbsDy > 0 && absDy > prevAbsDy * 2.4 && absDy > 10) return false;
      return true;
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || isDraggingAnyRef.current || isAnyColorPickerOpen()) return;
      if (gestureState.swipeRowId !== null) return;
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX) * 1.15) return;

      const rawDy = normalizeDeltaY(e);
      if (Math.abs(rawDy) < 0.25) return;

      const now = performance.now();
      const absDy = Math.abs(rawDy);
      const pageScroll = pageScrollRef.current;

      // 1) LOCKED STATE
      if (phaseRef.current === 'locked') {
        if (absorbClosingTailRef.current) {
          if (
            rawDy > 0 &&
            isContinuingStream(
              now,
              absorbClosingLastRef.current,
              absDy,
              absorbClosingPrevAbsDyRef.current
            )
          ) {
            absorbClosingLastRef.current = now;
            absorbClosingPrevAbsDyRef.current = absDy;
            e.preventDefault();
            if (pageScroll && openedFromTopRef.current) pageScroll.scrollTop = 0;
            return;
          }
          absorbClosingTailRef.current = false;
        }

        const scrollTop = pageScroll ? pageScroll.scrollTop : 0;
        if (scrollTop > 1) {
          todoBoundaryBlockedRef.current = true;
          todoBoundaryLastTimeRef.current = now;
          todoBoundaryPrevAbsDyRef.current = absDy;
          return;
        }

        if (rawDy >= 0) {
          todoBoundaryBlockedRef.current = false;
          return;
        }

        if (todoBoundaryBlockedRef.current) {
          if (
            isContinuingStream(
              now,
              todoBoundaryLastTimeRef.current,
              absDy,
              todoBoundaryPrevAbsDyRef.current
            )
          ) {
            todoBoundaryLastTimeRef.current = now;
            todoBoundaryPrevAbsDyRef.current = absDy;
            return;
          }
          todoBoundaryBlockedRef.current = false;
        }

        if (now < openCooldownUntilRef.current) {
          e.preventDefault();
          return;
        }

        measureFullNoteHeight();
        phaseRef.current = 'pulling-open';
        openedFromTopRef.current = true;
        setTopNotePulling(true);
        openAccumRef.current = 0;
        crossedOpenDetentRef.current = false;
      }

      // 2) ACTIVELY PULLING OPEN
      if (phaseRef.current === 'pulling-open') {
        e.preventDefault();
        const stepDy = clampWheelDelta(rawDy);
        const target = Math.min(fullNoteHeightRef.current, getViewportHeight());
        openAccumRef.current = Math.max(0, openAccumRef.current - stepDy);
        const visualH = mapPullToVisualHeight(openAccumRef.current, target);

        if (openAccumRef.current <= 0.5 && stepDy > 0) {
          snapClose({ silent: true });
          return;
        }

        if (!crossedOpenDetentRef.current && visualH >= OPEN_THRESHOLD_PX) {
          crossedOpenDetentRef.current = true;
          triggerHaptic('medium');
        } else if (crossedOpenDetentRef.current && visualH < OPEN_THRESHOLD_PX - 10) {
          crossedOpenDetentRef.current = false;
          triggerHaptic('selection');
        }

        if (visualH >= Math.min(target * 0.8, 108)) {
          snapOpen({ focus: true, withFeedback: false, absorbTail: true, fromTop: true });
          return;
        }

        scheduleInteractiveFrame(visualH, target, 'pulling', visualH, crossedOpenDetentRef.current);

        clearIdleTimer();
        idleTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'pulling-open') return;
          if (crossedOpenDetentRef.current) {
            snapOpen({ focus: true, withFeedback: false, absorbTail: false, fromTop: true });
          } else {
            snapClose({ silent: true });
          }
        }, 90);
        return;
      }

      // 3) OPEN STATE
      if (phaseRef.current === 'open') {
        if (absorbOpeningTailRef.current) {
          if (
            rawDy < 0 &&
            isContinuingStream(
              now,
              absorbOpeningLastRef.current,
              absDy,
              absorbOpeningPrevAbsDyRef.current
            )
          ) {
            absorbOpeningLastRef.current = now;
            absorbOpeningPrevAbsDyRef.current = absDy;
            e.preventDefault();
            return;
          }
          absorbOpeningTailRef.current = false;
        }

        const scrollTop = pageScroll ? pageScroll.scrollTop : 0;
        const tall = isTallNote();

        // Pulling down while open
        if (rawDy < 0) {
          if (scrollTop > 1) {
            // Let unified page scroll move smoothly back toward the top of the tall note
            return;
          }
          if (tall) {
            // Already at top of tall note; no layout-heavy auto->px overscroll thrash
            return;
          }
          // Subtle elastic overscroll feedback on short notes
          e.preventDefault();
          const target = Math.min(fullNoteHeightRef.current, getViewportHeight());
          overscrollAccumRef.current = Math.min(
            180,
            overscrollAccumRef.current + Math.abs(clampWheelDelta(rawDy))
          );
          const extra = 20 * (1 - Math.exp(-overscrollAccumRef.current / 65));
          scheduleInteractiveFrame(target + extra, target, 'open');

          clearIdleTimer();
          idleTimerRef.current = window.setTimeout(() => {
            if (phaseRef.current !== 'open') return;
            overscrollAccumRef.current = 0;
            const curTarget = Math.min(measureFullNoteHeight(), getViewportHeight());
            applyFrame(curTarget, curTarget, true, 260);
          }, 85);
          return;
        }

        // Unwinding overscroll smoothly on reversal
        if (overscrollAccumRef.current > 0) {
          e.preventDefault();
          overscrollAccumRef.current = Math.max(
            0,
            overscrollAccumRef.current - Math.abs(clampWheelDelta(rawDy)) * 1.4
          );
          const target = Math.min(fullNoteHeightRef.current, getViewportHeight());
          const extra = 20 * (1 - Math.exp(-overscrollAccumRef.current / 65));
          scheduleInteractiveFrame(target + extra, target, 'open');

          clearIdleTimer();
          if (overscrollAccumRef.current > 0) {
            idleTimerRef.current = window.setTimeout(() => {
              if (phaseRef.current !== 'open') return;
              overscrollAccumRef.current = 0;
              const curTarget = Math.min(measureFullNoteHeight(), getViewportHeight());
              applyFrame(curTarget, curTarget, true, 220);
            }, 85);
          }
          return;
        }

        // Tall notes scroll smoothly on the unified page scroller until hitting snapY (magnetic lock)
        if (tall) {
          return;
        }

        // Short note fits completely on screen -> push up collapses 1:1 and snaps & locks to todo list
        clearSettleTimer();
        measureFullNoteHeight();
        phaseRef.current = 'pulling-close';
        setTopNotePulling(true);
        closeAccumRef.current = 0;
        crossedCloseDetentRef.current = false;
      }

      // 4) ACTIVELY PULLING CLOSED (short note 1:1 collapse)
      if (phaseRef.current === 'pulling-close') {
        e.preventDefault();
        const stepDy = clampWheelDelta(rawDy);
        const target = Math.min(fullNoteHeightRef.current, getViewportHeight());
        closeAccumRef.current = Math.max(0, closeAccumRef.current + stepDy);

        if (closeAccumRef.current <= 0.5 && stepDy < 0) {
          snapOpen({ focus: false, withFeedback: false, absorbTail: false });
          return;
        }

        if (!crossedCloseDetentRef.current && closeAccumRef.current >= CLOSE_THRESHOLD_PX) {
          crossedCloseDetentRef.current = true;
          triggerHaptic('light');
        } else if (
          crossedCloseDetentRef.current &&
          closeAccumRef.current < CLOSE_THRESHOLD_PX - 10
        ) {
          crossedCloseDetentRef.current = false;
          triggerHaptic('selection');
        }

        if (closeAccumRef.current >= Math.min(target * 0.52, 84)) {
          snapClose({ silent: true, absorbTail: true });
          return;
        }

        const visualH = Math.max(0, target - closeAccumRef.current * 0.92);
        scheduleInteractiveFrame(visualH, target, 'open');

        clearIdleTimer();
        idleTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'pulling-close') return;
          if (crossedCloseDetentRef.current) {
            snapClose({ silent: true, absorbTail: false });
          } else {
            snapOpen({ focus: false, withFeedback: false, absorbTail: false });
          }
        }, 85);
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      clearIdleTimer();
    };
  }, [
    applyFrame,
    clearIdleTimer,
    clearSettleTimer,
    getViewportHeight,
    isTallNote,
    measureFullNoteHeight,
    pageScrollRef,
    scheduleInteractiveFrame,
    snapClose,
    snapOpen,
  ]);

  const openNote = useCallback(() => {
    const scrollTop = pageScrollRef.current ? pageScrollRef.current.scrollTop : 0;
    snapOpen({ focus: true, withFeedback: true, absorbTail: false, fromTop: scrollTop <= 1 });
  }, [pageScrollRef, snapOpen]);

  const closeNote = useCallback(
    (restoreFocus = false) => {
      snapClose({ silent: false, absorbTail: false, restoreFocus });
    },
    [snapClose]
  );

  return {
    isOpen,
    openNote,
    closeNote,
  };
}
