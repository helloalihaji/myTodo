import React, { useRef, useEffect, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Sun, Moon, ArrowLeftRight, Eye, EyeOff, Volume2, VolumeX } from 'lucide-react';
import { bind, play, setEnabled, unlock } from 'cuelume';
import clsx from 'clsx';
import TaskItem from './components/TaskItem';
import TaskGroup from './components/TaskGroup';
import { groupTasksByRelativeDate } from './utils/dateUtils';
import { triggerHaptic } from './utils/haptics';
import useTaskStore from './store';

type WebkitBridge = {
  messageHandlers?: {
    theme?: { postMessage: (v: boolean) => void };
    windowDrag?: { postMessage: (v: boolean) => void };
    zoom?: { postMessage: (v: number) => void };
  };
};

function App() {
  const {
    tasks,
    reorderTasks,
    isRTL,
    isDarkMode,
    isPrivacyMode,
    isSoundEnabled,
    zoomLevel,
    toggleDirection,
    toggleTheme,
    togglePrivacyMode,
    setPrivacyRevealedAll,
    toggleSound,
    zoomIn,
    zoomOut,
    resetZoom,
    undo,
  } = useTaskStore();
  const [showDoneTasks, setShowDoneTasks] = useState(false);
  const [isDraggingAny, setIsDraggingAny] = useState(false);
  const taskRefs = useRef<Record<string, HTMLInputElement>>({});
  const lastOverIdRef = useRef<string | null>(null);

  useEffect(() => bind(), []);

  useEffect(() => {
    setEnabled(isSoundEnabled);
  }, [isSoundEnabled]);

  useEffect(() => {
    useTaskStore.persist.rehydrate();
    if (useTaskStore.getState().isPrivacyMode) {
      setPrivacyRevealedAll(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
  }, [setPrivacyRevealedAll]);

  useEffect(() => {
    const handleWindowBlur = () => {
      setPrivacyRevealedAll(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        handleWindowBlur();
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [setPrivacyRevealedAll]);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      const webkit = (window as unknown as { webkit?: WebkitBridge }).webkit;
      webkit?.messageHandlers?.theme?.postMessage(isDarkMode);
    } catch {
      // Ignore outside macOS WKWebView
    }
  }, [isDarkMode]);

  useEffect(() => {
    const scale = zoomLevel || 1;
    try {
      const webkit = (window as unknown as { webkit?: WebkitBridge }).webkit;
      if (webkit?.messageHandlers?.zoom) {
        webkit.messageHandlers.zoom.postMessage(scale);
      } else {
        document.documentElement.style.zoom = String(scale);
      }
    } catch {
      document.documentElement.style.zoom = String(scale);
    }
  }, [zoomLevel]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        play('toggle', { direction: isPrivacyMode ? 'back' : 'forward' });
        togglePrivacyMode();
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          play('select', { emphasis: 'subtle', direction: 'forward' });
          zoomIn();
        } else if (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          play('select', { emphasis: 'subtle', direction: 'back' });
          zoomOut();
        } else if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          play('tap', { emphasis: 'subtle' });
          resetZoom();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, togglePrivacyMode, isPrivacyMode, zoomIn, zoomOut, resetZoom]);

  const handleWindowMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('input, textarea, button, a, [data-no-drag]')) {
      return;
    }
    try {
      const webkit = (window as unknown as { webkit?: WebkitBridge }).webkit;
      webkit?.messageHandlers?.windowDrag?.postMessage(true);
    } catch {
      // Ignore outside macOS WKWebView
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 2,
      },
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setIsDraggingAny(true);
    lastOverIdRef.current = String(event.active.id);
    triggerHaptic('medium');
  };

  const handleDragOver = (event: DragOverEvent) => {
    const overId = event.over ? String(event.over.id) : null;
    if (overId && overId !== lastOverIdRef.current) {
      const prevIdx = tasks.findIndex((t) => t.id === lastOverIdRef.current);
      const nextIdx = tasks.findIndex((t) => t.id === overId);
      lastOverIdRef.current = overId;
      triggerHaptic('selection');
      play('select', {
        emphasis: 'subtle',
        direction: nextIdx >= prevIdx ? 'forward' : 'back',
      });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setIsDraggingAny(false);
    lastOverIdRef.current = null;
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderTasks(active.id as string, over.id as string);
      triggerHaptic('light');
    }
  };

  const focusPrevious = (currentId: string) => {
    const currentIndex = tasks.findIndex((t) => t.id === currentId);
    if (currentIndex > 0) {
      const previousTask = tasks[currentIndex - 1];
      const input = taskRefs.current[previousTask.id];
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  };

  const focusNext = (currentId: string) => {
    const currentIndex = tasks.findIndex((t) => t.id === currentId);
    if (currentIndex < tasks.length - 1) {
      const nextTask = tasks[currentIndex + 1];
      taskRefs.current[nextTask.id]?.focus();
    }
  };

  const uncompletedTasks = tasks.filter((task) => !task.isDone);
  const completedTasks = tasks.filter((task) => task.isDone);
  const groupedCompletedTasks = groupTasksByRelativeDate(
    completedTasks,
    'completedAt',
    isRTL
  );

  return (
    <main
      onMouseDown={handleWindowMouseDown}
      className="min-h-screen flex flex-col justify-between bg-white dark:bg-[#18222d] transition-colors duration-200"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div className="w-full px-3 pt-10 pb-3 flex-1 flex flex-col justify-between">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragCancel={() => {
            setIsDraggingAny(false);
            lastOverIdRef.current = null;
            play('close', { emphasis: 'subtle' });
          }}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={uncompletedTasks.map((t) => t.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-0.5">
              {uncompletedTasks.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  isAnyDragging={isDraggingAny}
                  onFocusPrevious={() => focusPrevious(task.id)}
                  onFocusNext={() => focusNext(task.id)}
                  ref={(el) => {
                    if (el) {
                      taskRefs.current[task.id] = el;
                    }
                  }}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>

        <footer
          className="mt-auto pt-6 pb-1 flex flex-col items-center gap-1.5 text-gray-400/80 dark:text-gray-400/70"
          dir="ltr"
        >
          <div className="flex items-center gap-2 text-xs">
            {completedTasks.length > 0 && (
              <button
                data-no-drag
                onClick={() => {
                  const next = !showDoneTasks;
                  play(next ? 'open' : 'close', { emphasis: 'subtle' });
                  setShowDoneTasks(next);
                }}
                className="px-2 py-1 rounded hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors"
              >
                {completedTasks.length} Done item
                {completedTasks.length !== 1 ? 's' : ''}
              </button>
            )}
            <button
              data-no-drag
              data-cuelume-toggle
              onClick={toggleDirection}
              className="p-1.5 rounded hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors"
              title={isRTL ? 'Switch to LTR' : 'Switch to RTL'}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>
            <button
              data-no-drag
              onClick={() => {
                play('toggle', { direction: isPrivacyMode ? 'back' : 'forward' });
                togglePrivacyMode();
              }}
              className={clsx(
                'p-1.5 rounded hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors',
                isPrivacyMode
                  ? 'text-blue-400 dark:text-blue-400 hover:text-blue-500'
                  : 'hover:text-gray-700 dark:hover:text-gray-200'
              )}
              title={isPrivacyMode ? 'Disable privacy blur (⌘B)' : 'Enable privacy blur (⌘B)'}
            >
              {isPrivacyMode ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              data-no-drag
              onClick={async () => {
                const next = !isSoundEnabled;
                if (next) {
                  setEnabled(true);
                  await unlock();
                  play('toggle', { direction: 'forward' });
                } else {
                  setEnabled(false);
                }
                toggleSound();
              }}
              className={clsx(
                'p-1.5 rounded hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors',
                !isSoundEnabled
                  ? 'text-gray-400/50 dark:text-gray-500/50'
                  : 'hover:text-gray-700 dark:hover:text-gray-200'
              )}
              title={isSoundEnabled ? 'Mute interaction sounds' : 'Enable interaction sounds'}
            >
              {isSoundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              data-no-drag
              data-cuelume-toggle
              onClick={toggleTheme}
              className="p-1.5 rounded hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-white/[0.05] transition-colors"
              title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDarkMode ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
          <p className="text-xs font-light tracking-wide text-gray-400/65 dark:text-gray-500/75 text-center">
            Enter: new task · Enter twice: divider · Created with good vibe
          </p>
          {showDoneTasks && completedTasks.length > 0 && (
            <div className="w-full pt-4" dir={isRTL ? 'rtl' : 'ltr'}>
              {groupedCompletedTasks.map(([groupTitle, groupTasks]) => (
                <TaskGroup
                  key={groupTitle}
                  title={groupTitle}
                  tasks={groupTasks}
                  taskRefs={taskRefs}
                  onFocusPrevious={focusPrevious}
                  onFocusNext={focusNext}
                  onDragEnd={handleDragEnd}
                  isRTL={isRTL}
                />
              ))}
            </div>
          )}
        </footer>
      </div>
    </main>
  );
}

export default App;
