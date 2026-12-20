import React, { useRef, useEffect, useState, forwardRef, memo, useCallback } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { GripVertical, Circle, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import useTaskStore from '../store';
import { Task, TaskColor } from '../types';
import { ROW_COLOR_MAP } from '../constants/rowColors';
import { formatShortDate } from '../utils/dateUtils';
import { triggerHaptic } from '../utils/haptics';
import { useSwipeToDelete } from '../hooks/useSwipeToDelete';
import ColorPickerPopover from './ColorPickerPopover';
import VaporizeText from './VaporizeText';

export interface TaskItemProps {
  task: Task;
  isAboveFirstSection?: boolean;
  isAnyDragging?: boolean;
  isSortable?: boolean;
  isSoleEmptyTask?: boolean;
  onFocusPrevious: (taskId: string) => void;
  onFocusNext: (taskId: string) => void;
  onDeleteFocus?: (taskId: string) => void;
}

interface VaporizeMetrics {
  width: number;
  height: number;
  color: string;
  font: string;
  isRTL: boolean;
  scrollLeft: number;
}

const MODIFIER_KEYS = new Set([
  'Shift',
  'Meta',
  'Control',
  'Alt',
  'Tab',
  'CapsLock',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const REDACT_WIDTHS = [34, 46, 58, 42, 68, 52, 74, 38, 62, 48];

const TaskItem = memo(
  forwardRef<HTMLInputElement, TaskItemProps>(function TaskItem(
    {
      task,
      isAboveFirstSection = false,
      isAnyDragging = false,
      isSortable = true,
      isSoleEmptyTask = false,
      onFocusPrevious,
      onFocusNext,
      onDeleteFocus,
    },
    forwardedRef
  ) {
    const inputRef = useRef<HTMLInputElement | null>(null);
    const rowWrapRef = useRef<HTMLDivElement | null>(null);
    const timersRef = useRef<number[]>([]);

    const [isColorOpen, setIsColorOpen] = useState(false);
    const [completePhase, setCompletePhase] = useState<'idle' | 'vaporizing' | 'exiting'>('idle');
    const [vaporizeMetrics, setVaporizeMetrics] = useState<VaporizeMetrics | null>(null);

    const isRTL = useTaskStore((s) => s.isRTL);
    const isPrivacyMode = useTaskStore((s) => s.isPrivacyMode);
    const isPrivacyRevealedAll = useTaskStore((s) => s.isPrivacyRevealedAll);
    const updateTask = useTaskStore((s) => s.updateTask);
    const updateTaskLabel = useTaskStore((s) => s.updateTaskLabel);
    const deleteTask = useTaskStore((s) => s.deleteTask);
    const addTask = useTaskStore((s) => s.addTask);
    const setTaskSubItem = useTaskStore((s) => s.setTaskSubItem);
    const convertToSectionAndAddTask = useTaskStore((s) => s.convertToSectionAndAddTask);
    const removeNewlyCreatedFlag = useTaskStore((s) => s.removeNewlyCreatedFlag);
    const toggleTaskDone = useTaskStore((s) => s.toggleTaskDone);
    const setPrivacyRevealedAll = useTaskStore((s) => s.setPrivacyRevealedAll);

    const clearAllTimers = useCallback(() => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    }, []);

    useEffect(() => clearAllTimers, [clearAllTimers]);

    const handleSwipeDeleteCommit = useCallback(() => {
      clearAllTimers();
      setCompletePhase('exiting');
      const tm = window.setTimeout(() => {
        deleteTask(task.id);
      }, 165);
      timersRef.current.push(tm);
    }, [clearAllTimers, deleteTask, task.id]);

    const isRedacted = Boolean(isPrivacyMode && !isPrivacyRevealedAll && task.content);

    const {
      swipeOffset,
      isSwipeDragging,
      isSwipeDeletingRef,
      closeSwipe,
      triggerRowDelete,
    } = useSwipeToDelete({
      taskId: task.id,
      rowWrapRef,
      isRTL,
      disabled: isColorOpen || completePhase !== 'idle' || isAnyDragging,
      onDelete: handleSwipeDeleteCommit,
    });

    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging,
    } = useSortable({
      id: task.id,
      disabled: !isSortable || completePhase !== 'idle' || swipeOffset > 0,
    });

    useEffect(() => {
      if (task.isNewlyCreated && (!isPrivacyMode || isPrivacyRevealedAll)) {
        inputRef.current?.focus();
      }
    }, [task.isNewlyCreated, isPrivacyMode, isPrivacyRevealedAll]);

    const finishVaporize = useCallback(() => {
      setCompletePhase('exiting');
      const t = window.setTimeout(() => {
        toggleTaskDone(task.id);
      }, 160);
      timersRef.current.push(t);
    }, [task.id, toggleTaskDone]);

    const handleToggleDone = useCallback(() => {
      if (completePhase !== 'idle' || isSwipeDeletingRef.current) return;
      if (swipeOffset > 0) closeSwipe();

      if (task.isDone) {
        triggerHaptic('light');
        toggleTaskDone(task.id);
        return;
      }

      triggerHaptic('medium');
      const el = inputRef.current;
      // Never draw secret plaintext onto the canvas while Privacy Mode is concealing it
      if (el && task.content.trim() && !isRedacted) {
        const computed = window.getComputedStyle(el);
        setVaporizeMetrics({
          width: el.clientWidth || 300,
          height: el.clientHeight || 24,
          color: computed.color || '#f3f4f6',
          font: `${computed.fontWeight || '400'} ${computed.fontSize || '15px'} ${computed.fontFamily || 'Vazirmatn, sans-serif'}`,
          isRTL: computed.direction === 'rtl',
          scrollLeft: el.scrollLeft || 0,
        });
        setCompletePhase('vaporizing');
      } else {
        setCompletePhase('exiting');
        const t = window.setTimeout(() => {
          toggleTaskDone(task.id);
        }, 165);
        timersRef.current.push(t);
      }
    }, [closeSwipe, completePhase, isRedacted, isSwipeDeletingRef, swipeOffset, task.content, task.id, task.isDone, toggleTaskDone]);

    const setInputRefs = useCallback(
      (el: HTMLInputElement | null) => {
        inputRef.current = el;
        if (typeof forwardedRef === 'function') {
          forwardedRef(el);
        } else if (forwardedRef) {
          forwardedRef.current = el;
        }
      },
      [forwardedRef]
    );

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;

      if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') {
        e.preventDefault();
        if (isSoleEmptyTask) return;
        onDeleteFocus?.(task.id);
        triggerRowDelete();
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (task.isDone) {
          inputRef.current?.blur();
          return;
        }
        if (e.shiftKey) {
          if (!e.repeat) {
            triggerHaptic('light');
          }
          if (task.isNewlyCreated) removeNewlyCreatedFlag(task.id);
          addTask(task.id, true);
          return;
        }
        if (task.isSubItem && !task.content) {
          setTaskSubItem(task.id, false);
          return;
        }
        if (task.isNewlyCreated && !task.content) {
          convertToSectionAndAddTask(task.id);
        } else {
          addTask(task.id, false);
        }
      } else if (e.key === 'Backspace' && !task.content) {
        e.preventDefault();
        if (isSoleEmptyTask) return;
        onDeleteFocus?.(task.id);
        deleteTask(task.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onFocusPrevious(task.id);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onFocusNext(task.id);
      } else if (e.key === 'Escape') {
        setPrivacyRevealedAll(false);
        inputRef.current?.blur();
      } else if (!MODIFIER_KEYS.has(e.key) && task.isNewlyCreated) {
        removeNewlyCreatedFlag(task.id);
      }
    };

    const handleSelectColor = useCallback(
      (label: TaskColor | '') => updateTaskLabel(task.id, label),
      [task.id, updateTaskLabel]
    );

    const handleReturnFocus = useCallback(() => {
      if (!isPrivacyMode || isPrivacyRevealedAll) {
        inputRef.current?.focus();
      }
    }, [isPrivacyMode, isPrivacyRevealedAll]);

    const activeColor = task.label ? ROW_COLOR_MAP[task.label] : undefined;
    const isCheckedOrCompleting = Boolean(task.isDone || completePhase !== 'idle');

    const redactBarWidthPct = isRedacted
      ? Math.min(
          82,
          Math.max(
            24,
            REDACT_WIDTHS[
              task.id.split('').reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 1), 0) %
                REDACT_WIDTHS.length
            ] + Math.min(18, Math.floor(task.content.length * 0.45))
          )
        )
      : 0;

    const rowTextColorClass = task.isDone
      ? activeColor
        ? clsx(activeColor.text, 'line-through opacity-50')
        : 'line-through text-gray-400 dark:text-gray-500'
      : activeColor
        ? activeColor.text
        : isAboveFirstSection
          ? 'text-red-500 dark:text-red-400'
          : 'text-gray-900 dark:text-gray-100';

    const outerStyle: React.CSSProperties = {
      transform: transform ? `translate3d(0px, ${Math.round(transform.y)}px, 0)` : undefined,
      transition: isDragging ? 'none' : transition,
      zIndex: isDragging ? 50 : completePhase === 'vaporizing' ? 35 : isColorOpen ? 40 : undefined,
      willChange: isDragging || Boolean(transform) ? 'transform' : undefined,
      contain: swipeOffset > 0 && !isColorOpen ? 'paint' : undefined,
      marginInlineStart: !task.isDone && task.isSubItem ? '26px' : undefined,
    };

    const swipeTranslateX = isRTL ? Math.round(swipeOffset) : -Math.round(swipeOffset);
    const innerCardStyle: React.CSSProperties = {
      transform: isDragging
        ? 'scale(1.015) translateY(-1px)'
        : swipeOffset > 0
          ? `translate3d(${swipeTranslateX}px, 0, 0)`
          : undefined,
      zIndex: 2,
      transition: isSwipeDragging
        ? 'none'
        : isDragging
          ? 'transform 140ms cubic-bezier(0.22, 1.3, 0.36, 1), background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, opacity 150ms ease'
          : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease, opacity 160ms ease, max-height 160ms cubic-bezier(0.4, 0, 0.2, 1), padding 160ms ease',
    };

    const createdLabel = formatShortDate(task.createdAt, isRTL);
    const completedLabel = task.isDone && task.completedAt ? formatShortDate(task.completedAt, isRTL) : '';

    return (
      <div
        ref={(el) => {
          setNodeRef(el);
          rowWrapRef.current = el;
        }}
        role="listitem"
        style={outerStyle}
        className={clsx(
          'relative rounded-lg',
          swipeOffset > 0 && !isColorOpen ? 'overflow-hidden' : 'overflow-visible'
        )}
      >
        {swipeOffset > 0 && (
          <div
            data-no-drag
            dir={isRTL ? 'rtl' : 'ltr'}
            style={{
              position: 'absolute',
              insetInlineEnd: '2px',
              top: '2px',
              bottom: '2px',
              width: `${Math.max(0, Math.round(swipeOffset - 2))}px`,
              background:
                swipeOffset >= 115
                  ? `linear-gradient(${isRTL ? '270deg' : '90deg'}, #dc2626 0%, #b91c1c 100%)`
                  : `linear-gradient(${isRTL ? '270deg' : '90deg'}, #ef4444 0%, #dc2626 100%)`,
              borderRadius: '7px',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1,
              transition: isSwipeDragging
                ? 'none'
                : 'width 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease',
              opacity: Math.min(1, swipeOffset / 22),
            }}
          >
            <button
              type="button"
              data-no-drag
              aria-label={isRTL ? 'حذف تسک' : 'Delete task'}
              onClick={(ev) => {
                ev.stopPropagation();
                triggerRowDelete();
              }}
              className="w-full h-full flex items-center justify-center gap-1 text-white text-xs font-semibold whitespace-nowrap px-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <Trash2 className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
              <span
                className={clsx(
                  'transition-opacity duration-150',
                  swipeOffset >= 48 ? 'opacity-100' : 'opacity-0 w-0 overflow-hidden'
                )}
              >
                {isRTL ? 'حذف' : 'Delete'}
              </span>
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
              ? 'bg-white dark:bg-[#1e2a38] border-gray-200/70 dark:border-white/[0.08] shadow-lg shadow-black/10 dark:shadow-black/40'
              : isAnyDragging && 'opacity-70'
          )}
        >
          {isSortable ? (
            <div
              data-no-drag
              aria-label="Reorder task"
              {...attributes}
              {...listeners}
              className={clsx(
                'cursor-grab active:cursor-grabbing p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity duration-150 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
                isDragging
                  ? 'opacity-100 text-gray-400 dark:text-gray-300'
                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-gray-400 dark:text-gray-500'
              )}
            >
              <GripVertical className="w-4 h-4" aria-hidden="true" />
            </div>
          ) : (
            <div className="w-5 flex-shrink-0" aria-hidden="true" />
          )}

          {/* Check Button */}
          <button
            type="button"
            role="checkbox"
            aria-checked={Boolean(task.isDone)}
            aria-label={
              task.isDone
                ? `Mark "${task.content || 'task'}" incomplete`
                : `Mark "${task.content || 'task'}" done`
            }
            data-no-drag
            onClick={handleToggleDone}
            className={clsx(
              'relative flex-shrink-0 w-[18px] h-[18px] rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80 transition-opacity duration-200',
              completePhase === 'vaporizing' && 'opacity-70'
            )}
          >
            {completePhase === 'vaporizing' && (
              <span className="animate-check-ring absolute inset-0 rounded-full border border-emerald-400/60 pointer-events-none" />
            )}

            {isCheckedOrCompleting ? (
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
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
              <Circle
                aria-hidden="true"
                className="w-full h-full text-gray-300 dark:text-gray-600 hover:text-gray-400 dark:hover:text-gray-400 transition-transform duration-150 hover:scale-110 active:scale-90"
              />
            )}
          </button>

          <div className="flex-1 flex items-center gap-1 min-w-0">
            {/* Input Wrapper + Fine Dust Disintegration Canvas */}
            <div className="relative flex-1 min-w-0 flex items-center overflow-visible">
              <input
                ref={setInputRefs}
                dir="auto"
                aria-label={task.isSubItem ? 'Sub-task' : 'Task'}
                value={task.content}
                onMouseDown={() => {
                  if (isPrivacyMode && !isPrivacyRevealedAll) {
                    setPrivacyRevealedAll(true);
                  }
                }}
                onChange={(e) => {
                  if (isPrivacyMode && !isPrivacyRevealedAll) {
                    setPrivacyRevealedAll(true);
                  }
                  updateTask(task.id, e.target.value);
                }}
                onKeyDown={handleKeyDown}
                className={clsx(
                  'peer w-full min-w-0 bg-transparent outline-none text-[15px] leading-relaxed',
                  completePhase !== 'idle'
                    ? 'opacity-0 pointer-events-none'
                    : 'transition-opacity duration-200 ease-out',
                  rowTextColorClass,
                  isRedacted && 'opacity-0 select-none group-hover:opacity-100 focus:opacity-100'
                )}
              />

              {isRedacted && completePhase === 'idle' && (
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
                  isRTL={vaporizeMetrics.isRTL}
                  width={vaporizeMetrics.width}
                  height={vaporizeMetrics.height}
                  scrollLeft={vaporizeMetrics.scrollLeft}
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
              <ColorPickerPopover
                taskId={task.id}
                currentLabel={task.label || ''}
                isOpen={isColorOpen}
                onOpenChange={setIsColorOpen}
                onSelectColor={handleSelectColor}
                onReturnFocus={handleReturnFocus}
                onBeforeOpen={closeSwipe}
              />

              {/* Date: collapsed when not hovered, stays expanded while color palette is open */}
              <div
                dir={isRTL ? 'rtl' : 'ltr'}
                className={clsx(
                  'overflow-hidden transition-[max-width,opacity,margin] duration-200 ease-out text-[11px] text-gray-400/80 dark:text-gray-500/80 whitespace-nowrap select-none',
                  isColorOpen
                    ? 'max-w-[145px] opacity-100 ms-1'
                    : 'max-w-0 opacity-0 group-hover:max-w-[145px] group-hover:opacity-100 group-hover:ms-1'
                )}
              >
                {createdLabel}
                {completedLabel && <span className="ms-1.5">✓ {completedLabel}</span>}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  })
);

export default TaskItem;
