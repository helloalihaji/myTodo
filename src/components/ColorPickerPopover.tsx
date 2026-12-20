import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { TaskColor } from '../types';
import {
  ALL_COLOR_VALUES,
  COLOR_STEP_PX,
  MID_COLOR_INDEX,
  ROW_COLOR_MAP,
  ROW_COLORS,
} from '../constants/rowColors';
import { triggerHaptic } from '../utils/haptics';
import {
  claimColorPicker,
  releaseColorPicker,
  subscribeCloseColorPickers,
} from '../utils/gestureCoordinator';

interface ColorPickerPopoverProps {
  taskId: string;
  currentLabel: TaskColor | '';
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectColor: (label: TaskColor | '') => void;
  onReturnFocus?: () => void;
  onBeforeOpen?: () => void;
}

const BAR_HEIGHT_PX = 232;
const BAR_WIDTH_PX = 28;
const VIEWPORT_MARGIN = 8;

const normalizeWheelDeltaY = (e: WheelEvent): number => {
  if (e.deltaMode === 1) return e.deltaY * 24;
  if (e.deltaMode === 2) return e.deltaY * window.innerHeight;
  return e.deltaY;
};

export default function ColorPickerPopover({
  taskId,
  currentLabel,
  isOpen,
  onOpenChange,
  onSelectColor,
  onReturnFocus,
  onBeforeOpen,
}: ColorPickerPopoverProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const wheelAccumRef = useRef(0);
  const lastWheelStepTimeRef = useRef(0);
  const currentLabelRef = useRef<TaskColor | ''>(currentLabel);
  currentLabelRef.current = currentLabel;

  const [anchorPos, setAnchorPos] = useState<{ x: number; y: number } | null>(null);

  const activeColor = currentLabel ? ROW_COLOR_MAP[currentLabel] : undefined;
  const selectedColorIndex = Math.max(0, ALL_COLOR_VALUES.indexOf(currentLabel));
  const rawBarOffsetY = (MID_COLOR_INDEX - selectedColorIndex) * COLOR_STEP_PX;

  useEffect(() => {
    return subscribeCloseColorPickers((exceptId) => {
      if (exceptId !== taskId && isOpen) {
        onOpenChange(false);
      }
    });
  }, [isOpen, onOpenChange, taskId]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setAnchorPos(null);
      return;
    }
    const updateAnchor = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setAnchorPos({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    };
    updateAnchor();
    window.addEventListener('resize', updateAnchor);
    return () => window.removeEventListener('resize', updateAnchor);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      wheelAccumRef.current = 0;
      releaseColorPicker(taskId);
      return;
    }

    claimColorPicker(taskId);

    const stepColorBy = (deltaStep: number) => {
      const curIdx = Math.max(0, ALL_COLOR_VALUES.indexOf(currentLabelRef.current));
      const nextIdx = Math.max(0, Math.min(ALL_COLOR_VALUES.length - 1, curIdx + deltaStep));
      if (nextIdx === curIdx) {
        wheelAccumRef.current = 0;
        return;
      }
      const nextValue = ALL_COLOR_VALUES[nextIdx];
      currentLabelRef.current = nextValue;
      onSelectColor(nextValue);
      triggerHaptic('selection');
    };

    const handleMouseDownOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      onOpenChange(false);
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();

      const dy = normalizeWheelDeltaY(e);
      if (Math.abs(dy) < 0.25) return;

      // Reset accumulator on direction reversal so fast reverse never fires stale step
      if (wheelAccumRef.current !== 0 && Math.sign(dy) !== Math.sign(wheelAccumRef.current)) {
        wheelAccumRef.current = 0;
      }

      const now = performance.now();
      if (now - lastWheelStepTimeRef.current < 45) return;

      wheelAccumRef.current += dy;
      if (Math.abs(wheelAccumRef.current) >= 18) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        lastWheelStepTimeRef.current = now;
        stepColorBy(dir);
      }
    };

    const handleKeyDownMenu = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        stepColorBy(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        stepColorBy(-1);
      } else if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
        onReturnFocus?.();
      } else if (e.key === 'Tab') {
        onOpenChange(false);
      }
    };

    window.addEventListener('mousedown', handleMouseDownOutside, true);
    window.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    window.addEventListener('keydown', handleKeyDownMenu, true);

    return () => {
      releaseColorPicker(taskId);
      window.removeEventListener('mousedown', handleMouseDownOutside, true);
      window.removeEventListener('wheel', handleWheel, true);
      window.removeEventListener('keydown', handleKeyDownMenu, true);
    };
  }, [isOpen, onOpenChange, onReturnFocus, onSelectColor, taskId]);

  const handleSwatchClick = (nextValue: TaskColor | '') => {
    if (nextValue !== currentLabelRef.current) {
      onSelectColor(nextValue);
      triggerHaptic('selection');
    }
    onOpenChange(false);
    onReturnFocus?.();
  };

  // Clamp floating vertical bar cleanly inside viewport bounds
  let clampedLeft = 0;
  let clampedTop = 0;
  if (anchorPos) {
    const idealTop = anchorPos.y - BAR_HEIGHT_PX / 2 + rawBarOffsetY;
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - BAR_HEIGHT_PX - VIEWPORT_MARGIN);
    clampedTop = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, idealTop));

    const idealLeft = anchorPos.x - BAR_WIDTH_PX / 2;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - BAR_WIDTH_PX - VIEWPORT_MARGIN);
    clampedLeft = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, idealLeft));
  }

  return (
    <div
      className={clsx(
        'relative flex items-center justify-center h-6 transition-[width,opacity] duration-200 ease-out',
        isOpen
          ? 'w-6 opacity-100'
          : 'w-0 opacity-0 overflow-hidden group-hover:w-6 group-hover:opacity-100 group-focus-within:w-6 group-focus-within:opacity-100'
      )}
    >
      <button
        ref={triggerRef}
        type="button"
        data-no-drag
        aria-label="Text color (scroll to select)"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => {
          triggerHaptic('light');
          onBeforeOpen?.();
          onOpenChange(!isOpen);
        }}
        className={clsx(
          'p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800/80 flex items-center justify-center transition-transform duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
          isOpen && 'opacity-0 pointer-events-none'
        )}
        title="Text color (scroll to select)"
      >
        <span
          className={clsx(
            'w-3 h-3 rounded-full block transition-transform duration-200',
            activeColor ? activeColor.dot : 'border border-gray-400 dark:border-gray-500 bg-transparent'
          )}
        />
      </button>

      {isOpen &&
        anchorPos &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-label="Task text color"
            data-no-drag
            dir="ltr"
            style={{
              position: 'fixed',
              left: `${Math.round(clampedLeft)}px`,
              top: `${Math.round(clampedTop)}px`,
              transition: 'top 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="z-[100] flex flex-col items-center gap-[6px] px-1.5 py-2 rounded-full bg-white/95 dark:bg-[#1f2c3a]/95 backdrop-blur-md shadow-xl border border-gray-200/70 dark:border-white/[0.08]"
          >
            <button
              type="button"
              role="option"
              aria-selected={!currentLabel}
              aria-label="Default color"
              onClick={() => handleSwatchClick('')}
              className={clsx(
                'flex-shrink-0 w-[14px] h-[14px] rounded-full border border-gray-400 dark:border-gray-400 flex items-center justify-center transition-transform duration-150 hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400',
                !currentLabel &&
                  'scale-125 ring-2 ring-gray-400/70 dark:ring-white/80 ring-offset-1 dark:ring-offset-[#1f2c3a]'
              )}
              title="Default"
            >
              <span className="w-1.5 h-[1px] bg-gray-400 rotate-45" />
            </button>
            {ROW_COLORS.map((c) => {
              const isSelected = currentLabel === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => handleSwatchClick(c.value)}
                  className={clsx(
                    'flex-shrink-0 w-[14px] h-[14px] rounded-full transition-transform duration-150 hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400',
                    c.dot,
                    isSelected &&
                      'scale-125 ring-2 ring-white/95 dark:ring-white/90 ring-offset-1 dark:ring-offset-[#1f2c3a]'
                  )}
                />
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
