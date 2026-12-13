import { create } from 'zustand';
import { Task, TaskStore } from './types';
import { persist } from 'zustand/middleware';

const generateId = () => Math.random().toString(36).substring(2, 9);

const HISTORY_LIMIT = 50;

const defaultTask: Task = {
  id: generateId(),
  content: '',
  isSection: false,
  isNewlyCreated: true,
  isDone: false,
  completedAt: null,
  createdAt: new Date().toISOString(),
};

const clampZoom = (z: number) => Math.min(1.8, Math.max(0.7, Math.round(z * 10) / 10));

const useTaskStore = create<TaskStore>()(
  persist(
    (set, get) => ({
      tasks: [defaultTask],
      isRTL: false,
      isDarkMode: true,
      isPrivacyMode: false,
      isPrivacyRevealedAll: false,
      isSoundEnabled: true,
      zoomLevel: 1,
      history: [],
      historyIndex: -1,
      isMarkedTasksExpanded: false,

      saveToHistory: () =>
        set((state) => {
          const newHistory = state.history.slice(0, state.historyIndex + 1);
          const limitedHistory = [...newHistory, state.tasks];

          if (limitedHistory.length > HISTORY_LIMIT) {
            limitedHistory.splice(0, limitedHistory.length - HISTORY_LIMIT);
          }

          return {
            history: limitedHistory,
            historyIndex: limitedHistory.length - 1,
          };
        }),

      undo: () =>
        set((state) => {
          if (state.historyIndex < 0) return state;
          return {
            tasks: state.history[state.historyIndex],
            historyIndex: state.historyIndex - 1,
          };
        }),

      addTask: (afterId, isSubItem = false) => {
        const state = get();
        state.saveToHistory();
        set((state) => {
          const newTask: Task = {
            id: generateId(),
            content: '',
            isSection: false,
            isSubItem: Boolean(isSubItem),
            isNewlyCreated: true,
            isDone: false,
            completedAt: null,
            createdAt: new Date().toISOString(),
          };
          const index = state.tasks.findIndex((task) => task.id === afterId);
          const newTasks = [...state.tasks];
          newTasks.splice(index + 1, 0, newTask);
          return { tasks: newTasks };
        });
      },

      setTaskSubItem: (id, isSubItem) => {
        const state = get();
        state.saveToHistory();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, isSubItem } : task
          ),
        }));
      },

      updateTask: (id, content) => {
        const state = get();
        state.saveToHistory();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, content } : task
          ),
        }));
      },

      updateTaskNote: (id, note) => {
        const state = get();
        state.saveToHistory();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, note } : task
          ),
        }));
      },

      updateTaskLabel: (id, label) => {
        const state = get();
        state.saveToHistory();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, label } : task
          ),
        }));
      },

      deleteTask: (id) => {
        const state = get();
        state.saveToHistory();
        set((state) => {
          const remaining = state.tasks.filter((task) => task.id !== id);
          if (remaining.length === 0) {
            return {
              tasks: [
                {
                  id: generateId(),
                  content: "",
                  isSection: false,
                  isNewlyCreated: true,
                  isDone: false,
                  completedAt: null,
                  createdAt: new Date().toISOString(),
                },
              ],
            };
          }
          return { tasks: remaining };
        });
      },

      convertToSection: (id) => {
        const state = get();
        state.saveToHistory();
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, isSection: true } : task
          ),
        }));
      },

      removeNewlyCreatedFlag: (id) =>
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, isNewlyCreated: false } : task
          ),
        })),

      reorderTasks: (activeId, overId) => {
        const state = get();
        state.saveToHistory();
        set((state) => {
          const oldIndex = state.tasks.findIndex((task) => task.id === activeId);
          const newIndex = state.tasks.findIndex((task) => task.id === overId);
          if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) {
            return state;
          }

          const newTasks = [...state.tasks];
          const [movedTask] = newTasks.splice(oldIndex, 1);
          newTasks.splice(newIndex, 0, movedTask);

          return { tasks: newTasks };
        });
      },

      toggleTaskDone: (id) => {
        const state = get();
        state.saveToHistory();
        set((state) => {
          const taskIndex = state.tasks.findIndex((task) => task.id === id);
          const task = state.tasks[taskIndex];
          const newTasks = [...state.tasks];

          newTasks.splice(taskIndex, 1);

          const updatedTask = {
            ...task,
            isDone: !task.isDone,
            completedAt: !task.isDone ? new Date().toISOString() : null,
          };

          if (updatedTask.isDone) {
            const lastIncompleteTasks = newTasks.filter((t) => !t.isDone);
            const doneTasks = newTasks.filter((t) => t.isDone);
            return { tasks: [...lastIncompleteTasks, updatedTask, ...doneTasks] };
          } else {
            const incompleteTasks = newTasks.filter((t) => !t.isDone);
            const doneTasks = newTasks.filter((t) => t.isDone);
            return { tasks: [...incompleteTasks, updatedTask, ...doneTasks] };
          }
        });
      },

      toggleDirection: () =>
        set((state) => ({
          isRTL: !state.isRTL,
        })),

      toggleTheme: () =>
        set((state) => ({
          isDarkMode: !state.isDarkMode,
        })),

      togglePrivacyMode: () =>
        set((state) => ({
          isPrivacyMode: !state.isPrivacyMode,
          isPrivacyRevealedAll: false,
        })),

      setPrivacyRevealedAll: (revealed) =>
        set(() => ({
          isPrivacyRevealedAll: revealed,
        })),

      toggleSound: () =>
        set((state) => ({
          isSoundEnabled: !state.isSoundEnabled,
        })),

      zoomIn: () =>
        set((state) => ({
          zoomLevel: clampZoom((state.zoomLevel || 1) + 0.1),
        })),

      zoomOut: () =>
        set((state) => ({
          zoomLevel: clampZoom((state.zoomLevel || 1) - 0.1),
        })),

      resetZoom: () =>
        set(() => ({
          zoomLevel: 1,
        })),

      toggleMarkedTasksExpanded: () =>
        set((state) => ({
          isMarkedTasksExpanded: !state.isMarkedTasksExpanded,
        })),

      isBeforeFirstSection: (taskId) => {
        const state = get();
        const taskIndex = state.tasks.findIndex((task) => task.id === taskId);
        const firstSectionIndex = state.tasks.findIndex((task) => task.isSection);
        return firstSectionIndex !== -1 && taskIndex < firstSectionIndex;
      },
    }),
    {
      name: 'task-storage',
      skipHydration: true,
      partialize: (state) => ({
        tasks: state.tasks,
        isRTL: state.isRTL,
        isDarkMode: state.isDarkMode,
        isPrivacyMode: state.isPrivacyMode,
        isSoundEnabled: state.isSoundEnabled,
        zoomLevel: state.zoomLevel,
      }),
    }
  )
);


if (typeof window !== "undefined") {
  (window as any).__myTodoStore = useTaskStore;
  if (!(window as any).__myTodoWheelLocked) {
    (window as any).__myTodoWheelLocked = true;
    (window as any).__myTodoSwipeLock = { rowId: null, deleted: false, lastTime: 0, cooldownUntil: 0 };
    const lockScroll = () => {
      if (window.scrollX !== 0) window.scrollTo(0, window.scrollY);
      if (document.documentElement && document.documentElement.scrollLeft !== 0) document.documentElement.scrollLeft = 0;
      if (document.body && document.body.scrollLeft !== 0) document.body.scrollLeft = 0;
    };
    window.addEventListener("wheel", (ev) => {
      if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
        ev.preventDefault();
        const lk = (window as any).__myTodoSwipeLock;
        const now = performance.now();
        if (now - lk.lastTime >= 160 && now >= lk.cooldownUntil) {
          lk.rowId = null;
          lk.deleted = false;
        }
        lk.lastTime = now;
      }
      lockScroll();
    }, { passive: false, capture: true });
    window.addEventListener("scroll", lockScroll, { passive: true, capture: true });
  }
  (window as any).__myTodoPrependTask = (rawText: string, customId?: string) => {
    const text = String(rawText || "").trim();
    if (!text) return;
    const st = useTaskStore.getState();
    st.saveToHistory();
    const newTask: Task = {
      id: customId || generateId(),
      content: text,
      isSection: false,
      isNewlyCreated: false,
      isDone: false,
      completedAt: null,
      createdAt: new Date().toISOString(),
    };
    useTaskStore.setState((prev) => {
      const existing = Array.isArray(prev.tasks) ? prev.tasks : [];
      if (existing.length === 1 && !existing[0].content && !existing[0].isSection && !existing[0].isDone) {
        return { tasks: [newTask] };
      }
      return { tasks: [newTask, ...existing] };
    });
  };
  (window as any).__myTodoDeleteTask = (taskId?: string, fallbackText?: string) => {
    const st = useTaskStore.getState();
    st.saveToHistory();
    useTaskStore.setState((prev) => {
      const existing = Array.isArray(prev.tasks) ? prev.tasks : [];
      let rem = existing.filter((item) => !(taskId && item.id === taskId));
      if (rem.length === existing.length && fallbackText) {
        const idx = existing.findIndex((item) => item.content === fallbackText && !item.isDone);
        if (idx !== -1) {
          rem = [...existing.slice(0, idx), ...existing.slice(idx + 1)];
        }
      }
      if (rem.length === 0) {
        rem = [
          {
            id: generateId(),
            content: "",
            isSection: false,
            isNewlyCreated: true,
            isDone: false,
            completedAt: null,
            createdAt: new Date().toISOString(),
          },
        ];
      }
      return { tasks: rem };
    });
  };
}
export default useTaskStore;

