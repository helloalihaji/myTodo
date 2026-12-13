import React, { useRef, useEffect, useState, forwardRef } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { GripVertical, Circle, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import useTaskStore from '../store';
import { Task } from '../types';
import VaporizeText from './VaporizeText';
import { triggerHaptic } from '../utils/haptics';
import { play } from 'cuelume';

export const ROW_COLORS: {
  value: string;
  dot: string;
  text: string;
}[] = [
  { value: 'red', dot: 'bg-red-400', text: 'text-red-500 dark:text-red-400' },
  { value: 'orange', dot: 'bg-orange-400', text: 'text-orange-500 dark:text-orange-400' },
  { value: 'amber', dot: 'bg-amber-400', text: 'text-amber-500 dark:text-amber-400' },
  { value: 'yellow', dot: 'bg-yellow-300', text: 'text-yellow-600 dark:text-yellow-300' },
  { value: 'green', dot: 'bg-emerald-400', text: 'text-emerald-600 dark:text-emerald-400' },
  { value: 'teal', dot: 'bg-teal-400', text: 'text-teal-600 dark:text-teal-400' },
  { value: 'cyan', dot: 'bg-cyan-400', text: 'text-cyan-600 dark:text-cyan-400' },
  { value: 'blue', dot: 'bg-blue-400', text: 'text-blue-500 dark:text-blue-400' },
  { value: 'purple', dot: 'bg-purple-400', text: 'text-purple-500 dark:text-purple-400' },
  { value: 'pink', dot: 'bg-pink-400', text: 'text-pink-500 dark:text-pink-400' },
];

const ALL_COLOR_VALUES = ['', ...ROW_COLORS.map((c) => c.value)];
const MID_COLOR_INDEX = (ALL_COLOR_VALUES.length - 1) / 2; // 5 (exact midpoint of 11 items)
const COLOR_STEP_PX = 20; // 14px dot (h-3.5) + 6px gap (gap-1.5)

const ROW_COLOR_MAP: Record<string, { dot: string; text: string }> = Object.fromEntries(
  ROW_COLORS.map((c) => [c.value, { dot: c.dot, text: c.text }])
);

interface TaskItemProps {
  task: Task;
  onFocusPrevious: () => void;
  onFocusNext: () => void;
  isAnyDragging?: boolean;
}

interface VaporizeMetrics {
  width: number;
  height: number;
  color: string;
  font: string;
}

const formatDate = (dateString: string) => {
  if (!dateString) return '';

  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
};

const TaskItem = forwardRef<HTMLInputElement, TaskItemProps>(function TaskItem(
  { task, onFocusPrevious, onFocusNext, isAnyDragging = false },
  forwardedRef
) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const wheelAccumRef = useRef(0);
  const lastWheelStepTimeRef = useRef(0);
  const [isColorOpen, setIsColorOpen] = useState(false);
  const [completePhase, setCompletePhase] = useState<'idle' | 'vaporizing' | 'exiting'>('idle');
  const [vaporizeMetrics, setVaporizeMetrics] = useState<VaporizeMetrics | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isSwipeDragging, setIsSwipeDragging] = useState(false);
  const swipeOffsetRef = useRef(0);
  const swipeOpenRef = useRef(false);
  const swipeStartOpenRef = useRef(false);
  const swipeDeletingRef = useRef(false);
  const swipeTimerRef = useRef<number | null>(null);
  const rowWrapRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<number[]>([]);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    transition: {
      duration: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  });

  const {
    updateTask,
    updateTaskLabel,
    deleteTask,
    addTask,
    setTaskSubItem,
    convertToSection,
    removeNewlyCreatedFlag,
    toggleTaskDone,
    isBeforeFirstSection,
    isRTL,
    isPrivacyMode,
    isPrivacyRevealedAll,
    setPrivacyRevealedAll,
  } = useTaskStore();

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const finishVaporize = () => {
    setCompletePhase('exiting');
    const t = window.setTimeout(() => {
      toggleTaskDone(task.id);
    }, 160);
    timersRef.current.push(t);
  };

  const handleToggleDone = () => {
    if (task.isDone) {
      triggerHaptic('light');
      toggleTaskDone(task.id);
      return;
    }
    if (completePhase !== 'idle') return;

    triggerHaptic('medium');
    const el = inputRef.current;
    if (el && task.content.trim()) {
      const computed = window.getComputedStyle(el);
      setVaporizeMetrics({
        width: el.clientWidth || 300,
        height: el.clientHeight || 24,
        color: computed.color || '#f3f4f6',
        font: `${computed.fontWeight || '400'} ${computed.fontSize || '15px'} ${computed.fontFamily || 'Vazirmatn, sans-serif'}`,
      });
      setCompletePhase('vaporizing');
    } else {
      setCompletePhase('exiting');
      const t = window.setTimeout(() => {
        toggleTaskDone(task.id);
      }, 180);
      timersRef.current.push(t);
    }
  };

  // Lock horizontal axis (x = 0) so dragging never shifts the row sideways or creates empty gaps
  const verticalTransform = transform
    ? `translate3d(0px, ${Math.round(transform.y)}px, 0)`
    : undefined;

  const outerStyle: React.CSSProperties = {
    transform: verticalTransform,
    transition: isDragging ? 'none' : transition,
    zIndex: isDragging ? 50 : completePhase === 'vaporizing' ? 35 : isColorOpen ? 40 : undefined,
    willChange: isDragging || isAnyDragging ? 'transform' : undefined,
    contain: swipeOffset > 0 && !isColorOpen ? 'paint' : undefined,
    marginInlineStart: !task.isSection && task.isSubItem ? '26px' : undefined,
  };

  const closeSwipe = () => {
    if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
    swipeOffsetRef.current = 0;
    swipeOpenRef.current = false;
    swipeStartOpenRef.current = false;
    setIsSwipeDragging(false);
    setSwipeOffset(0);
  };

  const triggerRowDelete = () => {
    if (swipeDeletingRef.current) return;
    swipeDeletingRef.current = true;
    const lk = (window as any).__myTodoSwipeLock;
    if (lk) {
      lk.deleted = true;
      lk.cooldownUntil = performance.now() + 360;
    }
    if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
    triggerHaptic('medium');
    play('close', { emphasis: 'strong' });
    const fullW = rowWrapRef.current ? rowWrapRef.current.clientWidth : 380;
    swipeOffsetRef.current = fullW;
    setIsSwipeDragging(false);
    setSwipeOffset(fullW);
    setCompletePhase('exiting');
    const tm = window.setTimeout(() => {
      deleteTask(task.id);
    }, 165);
    timersRef.current.push(tm);
  };

  const handleRowWheel = (e: WheelEvent) => {
    if (isColorOpen || isDragging || completePhase !== 'idle' || swipeDeletingRef.current) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 0.5) return;
    e.preventDefault();
    e.stopPropagation();

    const lk = (window as any).__myTodoSwipeLock;
    if (lk) {
      if (lk.deleted || performance.now() < lk.cooldownUntil) return;
      if (!lk.rowId) {
        lk.rowId = task.id;
      } else if (lk.rowId !== task.id) {
        return;
      }
    }

    if (swipeOffsetRef.current === 0 && e.deltaX > 0) {
      swipeStartOpenRef.current = false;
      window.dispatchEvent(new CustomEvent('mytodo-close-swipes', { detail: task.id }));
    }

    if (!swipeStartOpenRef.current && swipeOffsetRef.current >= 76 && e.deltaX > 0 && e.deltaX < 4.2) return;

    const gain = swipeOffsetRef.current < 76 ? 0.85 : 0.52;
    const next = Math.max(0, Math.min(240, swipeOffsetRef.current + e.deltaX * gain));
    const fullThresh = swipeStartOpenRef.current ? 128 : 148;
    if (next >= fullThresh && e.deltaX > 0) {
      triggerRowDelete();
      return;
    }

    if (!swipeOpenRef.current && next >= 46) {
      swipeOpenRef.current = true;
      triggerHaptic('medium');
      play('open', { emphasis: 'subtle' });
    } else if (swipeOpenRef.current && next < 30) {
      swipeOpenRef.current = false;
      triggerHaptic('light');
      play('close', { emphasis: 'subtle' });
    }

    swipeOffsetRef.current = next;
    setIsSwipeDragging(true);
    setSwipeOffset(next);

    if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
    swipeTimerRef.current = window.setTimeout(() => {
      if (swipeDeletingRef.current) return;
      setIsSwipeDragging(false);
      if (swipeOpenRef.current || swipeOffsetRef.current >= 42) {
        swipeOpenRef.current = true;
        swipeStartOpenRef.current = true;
        swipeOffsetRef.current = 76;
        setSwipeOffset(76);
      } else {
        swipeOpenRef.current = false;
        swipeStartOpenRef.current = false;
        swipeOffsetRef.current = 0;
        setSwipeOffset(0);
      }
    }, 110);
  };

  useEffect(() => {
    const onOther = (ev: Event) => {
      const customEv = ev as CustomEvent<string>;
      if (customEv.detail !== task.id && swipeOffsetRef.current > 0) {
        closeSwipe();
      }
    };
    const onDown = (ev: MouseEvent) => {
      if (swipeOffsetRef.current > 0 && rowWrapRef.current && !rowWrapRef.current.contains(ev.target as Node)) {
        closeSwipe();
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && swipeOffsetRef.current > 0) {
        closeSwipe();
      }
    };
    const el = rowWrapRef.current;
    const wheelListener = (ev: WheelEvent) => handleRowWheel(ev);
    if (el) el.addEventListener('wheel', wheelListener, { passive: false });
    window.addEventListener('mytodo-close-swipes', onOther);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      if (el) el.removeEventListener('wheel', wheelListener);
      window.removeEventListener('mytodo-close-swipes', onOther);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
    };
  }, [task.id, isColorOpen, isDragging, completePhase]);

  const innerCardStyle: React.CSSProperties = {
    transform: isDragging
      ? 'scale(1.015) translateY(-1px)'
      : swipeOffset > 0
        ? `translate3d(-${Math.round(swipeOffset)}px, 0, 0)`
        : isAnyDragging
          ? 'scale(0.994)'
          : undefined,
    zIndex: 2,
    transition: isSwipeDragging
      ? 'none'
      : isDragging
        ? 'transform 140ms cubic-bezier(0.22, 1.3, 0.36, 1), background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, opacity 150ms ease'
        : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease, opacity 160ms ease, max-height 160ms cubic-bezier(0.4, 0, 0.2, 1), padding 160ms ease',
  };

  useEffect(() => {
    if (task.isNewlyCreated) {
      inputRef.current?.focus();
    }
  }, [task.isNewlyCreated]);

  const currentLabelRef = useRef(task.label || '');
  currentLabelRef.current = task.label || '';

  useEffect(() => {
    if (!isColorOpen) {
      wheelAccumRef.current = 0;
      return;
    }

    const stepColorBy = (deltaStep: number) => {
      const curIdx = Math.max(0, ALL_COLOR_VALUES.indexOf(currentLabelRef.current));
      const nextIdx = Math.max(0, Math.min(ALL_COLOR_VALUES.length - 1, curIdx + deltaStep));
      if (nextIdx !== curIdx) {
        const nextValue = ALL_COLOR_VALUES[nextIdx];
        currentLabelRef.current = nextValue;
        updateTaskLabel(task.id, nextValue);
        triggerHaptic('selection');
        play('select', {
          emphasis: 'subtle',
          direction: deltaStep > 0 ? 'forward' : 'back',
        });
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setIsColorOpen(false);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const now = performance.now();
      wheelAccumRef.current += e.deltaY;

      const threshold = 18;
      if (Math.abs(wheelAccumRef.current) >= threshold && now - lastWheelStepTimeRef.current >= 45) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        lastWheelStepTimeRef.current = now;
        stepColorBy(dir);
      }
    };

    const handleKeyDownMenu = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepColorBy(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepColorBy(-1);
      } else if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        setIsColorOpen(false);
        inputRef.current?.focus();
      }
    };

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDownMenu, true);

    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDownMenu, true);
    };
  }, [isColorOpen, task.id, updateTaskLabel]);

  const setInputRefs = (el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (typeof forwardedRef === 'function') {
      forwardedRef(el);
    } else if (forwardedRef) {
      forwardedRef.current = el;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        triggerHaptic('light');
        play('tap', { emphasis: 'subtle' });
        if (task.isNewlyCreated) {
          removeNewlyCreatedFlag(task.id);
        }
        addTask(task.id, true);
        return;
      }
      if (task.isSubItem && !task.content) {
        play('toggle', { direction: 'back', emphasis: 'subtle' });
        setTaskSubItem(task.id, false);
        return;
      }
      if (task.isNewlyCreated && !task.content) {
        play('toggle', { emphasis: 'subtle' });
        convertToSection(task.id);
        addTask(task.id, false);
      } else {
        play('tap', { emphasis: 'subtle' });
        addTask(task.id, false);
      }
    } else if (e.key === 'Backspace' && !task.content) {
      e.preventDefault();
      play('close', { emphasis: 'subtle' });
      deleteTask(task.id);
      onFocusPrevious();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onFocusPrevious();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onFocusNext();
    } else if (e.key === 'Escape') {
      setPrivacyRevealedAll(false);
      inputRef.current?.blur();
    } else if (e.key !== 'Enter' && task.isNewlyCreated) {
      removeNewlyCreatedFlag(task.id);
    }
  };

  if (task.isSection) {
    return (
      <div ref={setNodeRef} style={outerStyle} className="relative">
        <div
          style={innerCardStyle}
          className={clsx(
            'group flex items-center gap-1.5 py-1.5 px-1 mt-1 first:mt-0 rounded-lg border border-transparent',
            isDragging
              ? 'bg-white/95 dark:bg-[#1e2a38]/95 backdrop-blur-md border-gray-200/70 dark:border-white/[0.08] shadow-lg shadow-black/10 dark:shadow-black/40'
              : isAnyDragging && 'opacity-70'
          )}
        >
          <div
            data-no-drag
            {...attributes}
            {...listeners}
            className={clsx(
              'cursor-grab active:cursor-grabbing p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity',
              isDragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            )}
          >
            <GripVertical className="w-4 h-4 text-gray-400 dark:text-gray-400" />
          </div>
          <div className="flex-1 flex items-center">
            <div className="h-[1px] flex-1 bg-gray-200 dark:bg-gray-700/80" />
          </div>
          <button
            data-no-drag
            onClick={() => {
              play('close', { emphasis: 'subtle' });
              deleteTask(task.id);
            }}
            className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const isAboveFirstSection = isBeforeFirstSection(task.id);
  const activeColor = task.label ? ROW_COLOR_MAP[task.label] : undefined;
  const isCheckedOrCompleting = Boolean(task.isDone || completePhase !== 'idle');

  const selectedColorIndex = Math.max(0, ALL_COLOR_VALUES.indexOf(task.label || ''));
  // Shift the entire vertical bar up/down so the selected dot always sits dead-center on the row
  const barOffsetY = (MID_COLOR_INDEX - selectedColorIndex) * COLOR_STEP_PX;

  const isRedacted = Boolean(
    isPrivacyMode &&
      !isPrivacyRevealedAll &&
      task.content &&
      !isDragging &&
      completePhase === 'idle'
  );
  const redactSeed = task.id
    .split('')
    .reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 1), 0);
  const redactWidths = [34, 46, 58, 42, 68, 52, 74, 38, 62, 48];
  const redactBarWidthPct = Math.min(
    82,
    Math.max(
      24,
      redactWidths[redactSeed % redactWidths.length] +
        Math.min(18, Math.floor(task.content.length * 0.45))
    )
  );

  const rowTextColorClass = task.isDone
    ? activeColor
      ? clsx(activeColor.text, 'line-through opacity-50')
      : 'line-through text-gray-400 dark:text-gray-500'
    : activeColor
      ? activeColor.text
      : isAboveFirstSection
        ? 'text-red-500 dark:text-red-400'
        : 'text-gray-900 dark:text-gray-100';

  return (
    <div
      ref={(el) => {
        setNodeRef(el);
        rowWrapRef.current = el;
      }}
      style={outerStyle}
      className={clsx(
        'relative rounded-lg',
        swipeOffset > 0 && !isColorOpen ? 'overflow-hidden' : 'overflow-visible'
      )}
    >
      {swipeOffset > 0 && (
        <div
          data-no-drag
          dir="ltr"
          style={{
            position: 'absolute',
            right: '2px',
            top: '2px',
            bottom: '2px',
            width: `${Math.max(0, Math.round(swipeOffset - 2))}px`,
            background:
              swipeOffset >= 115
                ? 'linear-gradient(90deg, #dc2626 0%, #b91c1c 100%)'
                : 'linear-gradient(90deg, #ef4444 0%, #dc2626 100%)',
            borderRadius: '7px',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1,
            transition: isSwipeDragging ? 'none' : 'width 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease',
            opacity: Math.min(1, swipeOffset / 22),
          }}
        >
          <button
            type="button"
            data-no-drag
            onClick={(ev) => {
              ev.stopPropagation();
              triggerRowDelete();
            }}
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              padding: '0 6px',
              cursor: 'pointer',
            }}
          >
            <Trash2 className="w-3.5 h-3.5 flex-shrink-0" />
            {swipeOffset >= 48 && <span>{isRTL ? 'حذف' : 'Delete'}</span>}
          </button>
        </div>
      )}
      <div
        style={innerCardStyle}
        className={clsx(
          'group flex items-center gap-1.5 px-1 relative rounded-lg border border-transparent',
          swipeOffset > 0 && 'bg-white dark:bg-[#18222d]',
          completePhase === 'exiting'
            ? 'max-h-0 py-0 opacity-0 overflow-hidden'
            : 'max-h-12 py-0.5 overflow-visible',
          isDragging
            ? 'bg-white/95 dark:bg-[#1e2a38]/95 backdrop-blur-md border-gray-200/70 dark:border-white/[0.08] shadow-lg shadow-black/10 dark:shadow-black/40'
            : isAnyDragging && 'opacity-70'
        )}
      >
        <div
          data-no-drag
          {...attributes}
          {...listeners}
          className={clsx(
            'cursor-grab active:cursor-grabbing p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity duration-150',
            isDragging
              ? 'opacity-100 text-gray-400 dark:text-gray-300'
              : 'opacity-0 group-hover:opacity-100 text-gray-400 dark:text-gray-500'
          )}
        >
          <GripVertical className="w-4 h-4" />
        </div>

        {/* Check Button */}
        <button
          data-no-drag
          onClick={handleToggleDone}
          className={clsx(
            'relative flex-shrink-0 w-[18px] h-[18px] flex items-center justify-center focus:outline-none transition-opacity duration-200',
            completePhase === 'vaporizing' && 'opacity-70'
          )}
        >
          {completePhase === 'vaporizing' && (
            <span className="animate-check-ring absolute inset-0 rounded-full border border-emerald-400/60 pointer-events-none" />
          )}

          {isCheckedOrCompleting ? (
            <svg
              viewBox="0 0 24 24"
              className={clsx(
                'w-full h-full text-emerald-500 dark:text-emerald-400',
                completePhase !== 'idle' && 'animate-check-pop'
              )}
              fill="none"
            >
              <circle
                cx="12"
                cy="12"
                r="10"
                className="fill-emerald-500/15 dark:fill-emerald-400/20 stroke-emerald-500 dark:stroke-emerald-400"
                strokeWidth="2"
              />
              <path
                d="M8 12.5L10.8 15.3L16.2 9.5"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={clsx(completePhase !== 'idle' && 'animate-check-stroke')}
              />
            </svg>
          ) : (
            <Circle className="w-full h-full text-gray-300 dark:text-gray-600 hover:text-gray-400 dark:hover:text-gray-400 transition-transform duration-150 hover:scale-110 active:scale-90" />
          )}
        </button>

        <div className="flex-1 flex items-center gap-1 min-w-0">
          {/* Input Wrapper + Fine Dust Disintegration Canvas */}
          <div className="relative flex-1 min-w-0 flex items-center overflow-visible">
            <input
              ref={setInputRefs}
              value={task.content}
              onMouseDown={() => {
                if (isPrivacyMode && !isPrivacyRevealedAll) {
                  setPrivacyRevealedAll(true);
                }
              }}
              onFocus={() => {
                if (isPrivacyMode && !isPrivacyRevealedAll && document.hasFocus()) {
                  setPrivacyRevealedAll(true);
                }
              }}
              onChange={(e) => updateTask(task.id, e.target.value)}
              onKeyDown={handleKeyDown}
              className={clsx(
                'peer w-full min-w-0 bg-transparent outline-none text-[15px] leading-relaxed',
                completePhase !== 'idle' ? 'opacity-0 pointer-events-none' : 'transition-all duration-200 ease-out',
                rowTextColorClass,
                isRedacted &&
                  'opacity-0 select-none group-hover:opacity-100 focus:opacity-100'
              )}
            />

            {isRedacted && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center group-hover:opacity-0 peer-focus:opacity-0 transition-opacity duration-200 ease-out"
              >
                <div
                  style={{ width: `${redactBarWidthPct}%` }}
                  className="h-[11px] rounded-[5px] bg-slate-200/80 dark:bg-slate-700/50"
                />
              </div>
            )}

            {completePhase === 'vaporizing' && vaporizeMetrics && (
              <VaporizeText
                text={task.content}
                color={vaporizeMetrics.color}
                font={vaporizeMetrics.font}
                isRTL={isRTL}
                width={vaporizeMetrics.width}
                height={vaporizeMetrics.height}
                onComplete={finishVaporize}
              />
            )}
          </div>

          <div
            className={clsx(
              'flex items-center flex-shrink-0 transition-opacity duration-200',
              completePhase !== 'idle' && 'opacity-0 pointer-events-none'
            )}
            data-no-drag
          >
            {/* Color Picker Trigger + Vertical Sliding Bar Centered on Selected Color */}
            <div
              ref={colorMenuRef}
              className={clsx(
                'relative flex items-center justify-center h-6 transition-all duration-300 ease-out',
                isColorOpen
                  ? 'w-6 opacity-100 overflow-visible'
                  : 'w-0 opacity-0 overflow-hidden group-hover:w-6 group-hover:opacity-100 group-hover:overflow-visible'
              )}
            >
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  if (swipeOffsetRef.current > 0) closeSwipe();
                  setIsColorOpen((v) => !v);
                }}
                className={clsx(
                  'p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800/80 flex items-center justify-center transition-all duration-150 active:scale-90',
                  isColorOpen && 'opacity-0 pointer-events-none'
                )}
                title="Text color (scroll to select)"
              >
                <span
                  className={clsx(
                    'w-3 h-3 rounded-full block transition-transform duration-300',
                    activeColor
                      ? activeColor.dot
                      : 'border border-gray-400 dark:border-gray-500 bg-transparent'
                  )}
                />
              </button>

              {/* Vertical Bar: slides up and down so the selected color is always in the exact center */}
              <div
                dir="ltr"
                style={{
                  transform: `translate3d(-50%, calc(-50% + ${barOffsetY}px), 0) scale(${isColorOpen ? 1 : 0.75})`,
                  transformOrigin: `50% ${16 + selectedColorIndex * COLOR_STEP_PX}px`,
                  transition:
                    'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, filter 180ms ease',
                }}
                className={clsx(
                  'absolute left-1/2 top-1/2 z-50 flex flex-col items-center gap-[6px] px-1.5 py-2 rounded-full bg-white/95 dark:bg-[#1f2c3a]/95 backdrop-blur-md shadow-xl border border-gray-200/70 dark:border-white/[0.08]',
                  isColorOpen
                    ? 'opacity-100 blur-0 pointer-events-auto'
                    : 'opacity-0 blur-[2px] pointer-events-none'
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    play('select');
                    updateTaskLabel(task.id, '');
                    setIsColorOpen(false);
                    inputRef.current?.focus();
                  }}
                  className={clsx(
                    'flex-shrink-0 w-[14px] h-[14px] rounded-full border border-gray-400 dark:border-gray-400 flex items-center justify-center transition-transform duration-200 hover:scale-125',
                    !task.label &&
                      'scale-125 ring-2 ring-gray-400/70 dark:ring-white/80 ring-offset-1 dark:ring-offset-[#1f2c3a]'
                  )}
                  title="Default"
                >
                  <span className="w-1.5 h-[1px] bg-gray-400 rotate-45" />
                </button>
                {ROW_COLORS.map((c) => {
                  const isSelected = task.label === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        play('select');
                        updateTaskLabel(task.id, c.value);
                        setIsColorOpen(false);
                        inputRef.current?.focus();
                      }}
                      className={clsx(
                        'flex-shrink-0 w-[14px] h-[14px] rounded-full transition-transform duration-200 hover:scale-125',
                        c.dot,
                        isSelected &&
                          'scale-125 ring-2 ring-white/95 dark:ring-white/90 ring-offset-1 dark:ring-offset-[#1f2c3a]'
                      )}
                    />
                  );
                })}
              </div>
            </div>

            {/* Date: collapsed (max-w-0) when not hovered, stays expanded while color palette is open */}
            <div
              dir="ltr"
              className={clsx(
                'overflow-hidden transition-all duration-300 ease-out text-[11px] text-gray-400/80 dark:text-gray-500/80 whitespace-nowrap select-none',
                isColorOpen
                  ? 'max-w-[90px] opacity-100 ms-1'
                  : 'max-w-0 opacity-0 group-hover:max-w-[90px] group-hover:opacity-100 group-hover:ms-1'
              )}
            >
              {formatDate(task.createdAt)}
              {task.isDone && task.completedAt && (
                <span className="ml-1.5">✓ {formatDate(task.completedAt)}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default TaskItem;
