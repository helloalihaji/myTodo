import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Sun, Moon, ArrowLeftRight, Eye, EyeOff, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import TaskItem from './components/TaskItem';
import SectionDividerItem from './components/SectionDividerItem';
import TaskGroup from './components/TaskGroup';
import TopNoteDrawer from './components/TopNoteDrawer';
import { TOP_NOTE_LAYOUT } from './hooks/useTopNoteGesture';
import { groupTasksByRelativeDate, toPersianDigits } from './utils/dateUtils';
import { triggerHaptic } from './utils/haptics';
import { postNativeTheme, postNativeWindowDrag, postNativeZoom } from './utils/macBridge';
import useTaskStore from './store';

function App() {
  const tasks = useTaskStore((s) => s.tasks);
  const isRTL = useTaskStore((s) => s.isRTL);
  const isDarkMode = useTaskStore((s) => s.isDarkMode);
  const isPrivacyMode = useTaskStore((s) => s.isPrivacyMode);
  const isPrivacyRevealedAll = useTaskStore((s) => s.isPrivacyRevealedAll);
  const zoomLevel = useTaskStore((s) => s.zoomLevel);

  const reorderTasks = useTaskStore((s) => s.reorderTasks);
  const toggleDirection = useTaskStore((s) => s.toggleDirection);
  const toggleTheme = useTaskStore((s) => s.toggleTheme);
  const togglePrivacyMode = useTaskStore((s) => s.togglePrivacyMode);
  const setPrivacyRevealedAll = useTaskStore((s) => s.setPrivacyRevealedAll);
  const zoomIn = useTaskStore((s) => s.zoomIn);
  const zoomOut = useTaskStore((s) => s.zoomOut);
  const resetZoom = useTaskStore((s) => s.resetZoom);
  const undo = useTaskStore((s) => s.undo);
  const redo = useTaskStore((s) => s.redo);

  const [showDoneTasks, setShowDoneTasks] = useState(false);
  const [isDraggingAny, setIsDraggingAny] = useState(false);
  const [isTopNoteOpen, setIsTopNoteOpen] = useState(false);
  const [isTopNoteFocused, setIsTopNoteFocused] = useState(false);

  const pageScrollRef = useRef<HTMLDivElement>(null);
  const todoSectionRef = useRef<HTMLDivElement>(null);
  const taskRefs = useRef<Record<string, HTMLInputElement>>({});
  const lastOverIdRef = useRef<string | null>(null);

  // Prevent browser file/URL drag-and-drop navigation inside WKWebView
  useEffect(() => {
    const preventNavDrop = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', preventNavDrop);
    window.addEventListener('drop', preventNavDrop);
    return () => {
      window.removeEventListener('dragover', preventNavDrop);
      window.removeEventListener('drop', preventNavDrop);
    };
  }, []);

  // Re-lock Privacy Mode on window blur (never destroy focus in normal mode)
  useEffect(() => {
    const handleWindowBlur = () => {
      if (!useTaskStore.getState().isPrivacyMode) return;
      setPrivacyRevealedAll(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };
    const handleVisibilityChange = () => {
      if (document.hidden) handleWindowBlur();
    };
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [setPrivacyRevealedAll]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    postNativeTheme(isDarkMode);
  }, [isDarkMode]);

  useEffect(() => {
    const scale = zoomLevel || 1;
    if (!postNativeZoom(scale)) {
      document.documentElement.style.zoom = String(scale);
    }
  }, [zoomLevel]);

  const blurActiveElement = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  // Global keyboard shortcuts (layout-independent via e.code for Persian/English)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      if (e.code === 'KeyZ') {
        const activeEl = document.activeElement;
        if (activeEl instanceof HTMLTextAreaElement && activeEl.hasAttribute('data-top-note-input')) {
          if (!e.isTrusted) {
            e.preventDefault();
            document.execCommand(e.shiftKey ? 'redo' : 'undo');
          }
          return;
        }
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (e.code === 'KeyB' && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat) return;
        const willEnable = !useTaskStore.getState().isPrivacyMode;
        togglePrivacyMode();
        if (willEnable) blurActiveElement();
        return;
      }

      if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') {
        e.preventDefault();
        zoomIn();
      } else if (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        zoomOut();
      } else if (!e.shiftKey && (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
        e.preventDefault();
        resetZoom();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [blurActiveElement, redo, resetZoom, togglePrivacyMode, undo, zoomIn, zoomOut]);

  const handleWindowMouseDown = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('input, textarea, button, a, [data-no-drag]')) {
      return;
    }
    postNativeWindowDrag();
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 2 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setIsDraggingAny(true);
    lastOverIdRef.current = String(event.active.id);
    triggerHaptic('medium');
  }, []);

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const overId = event.over ? String(event.over.id) : null;
    if (overId && overId !== lastOverIdRef.current) {
      lastOverIdRef.current = overId;
      triggerHaptic('selection');
    }
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setIsDraggingAny(false);
      lastOverIdRef.current = null;
      const { active, over } = event;
      if (over && active.id !== over.id) {
        reorderTasks(String(active.id), String(over.id));
        triggerHaptic('light');
      }
    },
    [reorderTasks]
  );

  const uncompletedTasks = useMemo(() => tasks.filter((t) => !t.isDone), [tasks]);
  const completedTasks = useMemo(() => tasks.filter((t) => t.isDone), [tasks]);
  const firstSectionIndex = useMemo(
    () => uncompletedTasks.findIndex((t) => t.isSection),
    [uncompletedTasks]
  );
  const groupedCompletedTasks = useMemo(
    () => groupTasksByRelativeDate(completedTasks, 'completedAt', isRTL),
    [completedTasks, isRTL]
  );

  const focusableActiveIds = useMemo(
    () => uncompletedTasks.filter((t) => !t.isSection).map((t) => t.id),
    [uncompletedTasks]
  );

  const focusableDoneIds = useMemo(
    () =>
      showDoneTasks
        ? groupedCompletedTasks.flatMap(([, list]) => list).filter((t) => !t.isSection).map((t) => t.id)
        : [],
    [groupedCompletedTasks, showDoneTasks]
  );

  const soleEmptyActiveId =
    focusableActiveIds.length === 1 &&
    uncompletedTasks.length === 1 &&
    !uncompletedTasks[0].content
      ? focusableActiveIds[0]
      : null;

  const registerTaskRef = useCallback((taskId: string, el: HTMLInputElement | null) => {
    if (el) {
      taskRefs.current[taskId] = el;
    } else {
      delete taskRefs.current[taskId];
    }
  }, []);

  const focusInputById = useCallback((id: string | undefined, caretAtEnd = false) => {
    if (!id) return;
    const input = taskRefs.current[id];
    if (input && input.isConnected) {
      input.focus();
      if (caretAtEnd) {
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  }, []);

  const focusPrevious = useCallback(
    (currentId: string) => {
      const list = focusableActiveIds.includes(currentId) ? focusableActiveIds : focusableDoneIds;
      const idx = list.indexOf(currentId);
      if (idx > 0) focusInputById(list[idx - 1], true);
    },
    [focusInputById, focusableActiveIds, focusableDoneIds]
  );

  const focusNext = useCallback(
    (currentId: string) => {
      const list = focusableActiveIds.includes(currentId) ? focusableActiveIds : focusableDoneIds;
      const idx = list.indexOf(currentId);
      if (idx !== -1 && idx < list.length - 1) focusInputById(list[idx + 1], false);
    },
    [focusInputById, focusableActiveIds, focusableDoneIds]
  );

  const handleDeleteFocus = useCallback(
    (currentId: string) => {
      const list = focusableActiveIds.includes(currentId) ? focusableActiveIds : focusableDoneIds;
      const idx = list.indexOf(currentId);
      const targetId = idx > 0 ? list[idx - 1] : list[idx + 1];
      if (targetId) {
        requestAnimationFrame(() => focusInputById(targetId, true));
      }
    },
    [focusInputById, focusableActiveIds, focusableDoneIds]
  );

  const isPrivacyTemporarilyRevealed = isPrivacyMode && isPrivacyRevealedAll;

  return (
    <main
      onMouseDown={handleWindowMouseDown}
      className="relative h-screen overflow-hidden bg-white dark:bg-[#18222d] transition-colors duration-200"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <h1 className="sr-only">myTodo</h1>

      <div
        ref={pageScrollRef}
        className="h-full w-full overflow-y-auto overscroll-y-none"
      >
        <TopNoteDrawer
          pageScrollRef={pageScrollRef}
          todoSectionRef={todoSectionRef}
          isDraggingAny={isDraggingAny}
          onOpenStateChange={setIsTopNoteOpen}
          onFocusStateChange={setIsTopNoteFocused}
        />

        <div
          ref={todoSectionRef}
          style={{ paddingTop: `${TOP_NOTE_LAYOUT.LOCKED_TODO_PAD_TOP}px` }}
          className={clsx(
            'w-full px-3 min-h-screen pb-3 flex flex-col justify-between transition-opacity duration-200',
            isTopNoteOpen && isTopNoteFocused && !isDraggingAny ? 'opacity-80' : 'opacity-100'
          )}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragCancel={() => {
              setIsDraggingAny(false);
              lastOverIdRef.current = null;
            }}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={uncompletedTasks.map((t) => t.id)}
              strategy={verticalListSortingStrategy}
            >
              <div role="list" aria-label="Active tasks" className="space-y-0.5">
                {uncompletedTasks.map((task, index) =>
                  task.isSection ? (
                    <SectionDividerItem
                      key={task.id}
                      task={task}
                      isAnyDragging={isDraggingAny}
                    />
                  ) : (
                    <TaskItem
                      key={task.id}
                      task={task}
                      isAboveFirstSection={firstSectionIndex !== -1 && index < firstSectionIndex}
                      isAnyDragging={isDraggingAny}
                      isSoleEmptyTask={task.id === soleEmptyActiveId}
                      onFocusPrevious={focusPrevious}
                      onFocusNext={focusNext}
                      onDeleteFocus={handleDeleteFocus}
                      ref={(el) => registerTaskRef(task.id, el)}
                    />
                  )
                )}
              </div>
            </SortableContext>
          </DndContext>

          <div className="mt-auto pt-6">
            {showDoneTasks && completedTasks.length > 0 && (
              <section
                aria-label={isRTL ? 'تسک‌های انجام‌شده' : 'Completed tasks'}
                className="w-full pb-4 mb-3 border-b border-gray-200/70 dark:border-white/[0.06]"
                dir={isRTL ? 'rtl' : 'ltr'}
              >
                <h2 className="sr-only">{isRTL ? 'تسک‌های انجام‌شده' : 'Completed tasks'}</h2>
                {groupedCompletedTasks.map(([groupTitle, groupTasks]) => (
                  <TaskGroup
                    key={groupTitle}
                    title={groupTitle}
                    tasks={groupTasks}
                    registerTaskRef={registerTaskRef}
                    onFocusPrevious={focusPrevious}
                    onFocusNext={focusNext}
                    onDeleteFocus={handleDeleteFocus}
                  />
                ))}
              </section>
            )}

            <footer
              className="pb-1 flex flex-col items-center gap-1.5 text-gray-400/80 dark:text-gray-400/70"
              dir="ltr"
            >
              <div className="flex items-center gap-2 text-xs">
                {completedTasks.length > 0 && (
                  <button
                    type="button"
                    data-no-drag
                    aria-expanded={showDoneTasks}
                    onClick={() => setShowDoneTasks((v) => !v)}
                    className={clsx(
                      'inline-flex items-center gap-1 px-2 py-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
                      showDoneTasks
                        ? 'text-gray-700 dark:text-gray-200 bg-gray-100/80 dark:bg-white/[0.06]'
                        : 'hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-white/[0.05]'
                    )}
                  >
                    <span>
                      {isRTL
                        ? `${toPersianDigits(completedTasks.length)} انجام‌شده`
                        : `${completedTasks.length} Done item${completedTasks.length !== 1 ? 's' : ''}`}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={clsx(
                        'w-3 h-3 transition-transform duration-200',
                        showDoneTasks && 'rotate-180'
                      )}
                    />
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag
                  aria-label={isRTL ? 'Switch to LTR' : 'Switch to RTL'}
                  aria-pressed={isRTL}
                  onClick={toggleDirection}
                  className={clsx(
                    'p-1.5 rounded hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
                    isRTL
                      ? 'text-blue-500 dark:text-blue-400'
                      : 'hover:text-gray-700 dark:hover:text-gray-200'
                  )}
                  title={isRTL ? 'Switch to LTR' : 'Switch to RTL'}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-no-drag
                  aria-label={
                    isPrivacyTemporarilyRevealed
                      ? 'Re-lock privacy mode'
                      : isPrivacyMode
                        ? 'Disable privacy redaction (⌘B)'
                        : 'Enable privacy redaction (⌘B)'
                  }
                  aria-pressed={isPrivacyMode}
                  onClick={() => {
                    if (isPrivacyTemporarilyRevealed) {
                      setPrivacyRevealedAll(false);
                      blurActiveElement();
                      return;
                    }
                    const willEnable = !isPrivacyMode;
                    togglePrivacyMode();
                    if (willEnable) blurActiveElement();
                  }}
                  className={clsx(
                    'p-1.5 rounded hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
                    isPrivacyTemporarilyRevealed
                      ? 'text-amber-500 dark:text-amber-400'
                      : isPrivacyMode
                        ? 'text-blue-500 dark:text-blue-400'
                        : 'hover:text-gray-700 dark:hover:text-gray-200'
                  )}
                  title={
                    isPrivacyTemporarilyRevealed
                      ? 'Re-lock privacy redaction'
                      : isPrivacyMode
                        ? 'Disable privacy redaction (⌘B)'
                        : 'Enable privacy redaction (⌘B)'
                  }
                >
                  {isPrivacyMode && !isPrivacyTemporarilyRevealed ? (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  data-no-drag
                  aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                  aria-pressed={isDarkMode}
                  onClick={toggleTheme}
                  className="p-1.5 rounded hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                  title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                  {isDarkMode ? (
                    <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-xs font-light tracking-wide text-gray-400/65 dark:text-gray-500/75 text-center">
                {isRTL
                  ? 'Enter: تسک جدید · Shift+Enter: زیرتسک · دو بار Enter: خط جداکننده'
                  : 'Enter: new task · Shift+Enter: sub-task · Enter twice: divider'}
              </p>
            </footer>
          </div>
        </div>
      </div>
    </main>
  );
}

export default App;
