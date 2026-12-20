import { create } from 'zustand';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';
import { Task, TaskColor, TaskStore } from './types';
import { isValidTaskColor } from './constants/rowColors';

const HISTORY_LIMIT = 50;
const COALESCE_WINDOW_MS = 650;
const MAX_TASK_CONTENT_LENGTH = 10_000;
const STORAGE_KEY = 'task-storage';
const CORRUPT_BACKUP_KEY = 'task-storage-corrupt-backup';

const generateId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const createEmptyTask = (overrides: Partial<Task> = {}): Task => ({
  id: generateId(),
  content: '',
  isSection: false,
  isSubItem: false,
  isNewlyCreated: true,
  isDone: false,
  completedAt: null,
  createdAt: new Date().toISOString(),
  ...overrides,
});

const clampZoom = (z: number): number => {
  if (!Number.isFinite(z)) return 1;
  return Math.min(1.8, Math.max(0.7, Math.round(z * 10) / 10));
};

const stripNewlyCreated = (tasks: Task[]): Task[] =>
  tasks.map((task) => (task.isNewlyCreated ? { ...task, isNewlyCreated: false } : task));

const ensureActiveTask = (tasks: Task[]): Task[] => {
  if (tasks.some((t) => !t.isDone && !t.isSection)) {
    return tasks;
  }
  const active = tasks.filter((t) => !t.isDone);
  const done = tasks.filter((t) => t.isDone);
  return [...active, createEmptyTask({ isNewlyCreated: false }), ...done];
};

const sanitizeTasks = (raw: unknown): Task[] => {
  if (!Array.isArray(raw)) {
    return [createEmptyTask({ isNewlyCreated: false })];
  }
  const seenIds = new Set<string>();
  const valid: Task[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    let id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateId();
    while (seenIds.has(id)) {
      id = generateId();
    }
    seenIds.add(id);

    const isDone = Boolean(obj.isDone);
    const createdAt =
      typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
        ? obj.createdAt
        : new Date().toISOString();
    const completedAt =
      isDone && typeof obj.completedAt === 'string' && !Number.isNaN(Date.parse(obj.completedAt))
        ? obj.completedAt
        : isDone
          ? createdAt
          : null;

    valid.push({
      id,
      content: typeof obj.content === 'string' ? obj.content.slice(0, MAX_TASK_CONTENT_LENGTH) : '',
      isSection: Boolean(obj.isSection),
      isSubItem: Boolean(obj.isSubItem),
      isNewlyCreated: false,
      isDone,
      completedAt,
      createdAt,
      label: isValidTaskColor(obj.label) ? obj.label : '',
    });
  }

  return ensureActiveTask(valid);
};

let lastEditMeta: { taskId: string; field: 'content' | 'label'; time: number } | null = null;

const pushPastSnapshot = (past: Task[][], snapshot: Task[]): Task[][] => {
  const next = [...past, stripNewlyCreated(snapshot)];
  if (next.length > HISTORY_LIMIT) {
    next.splice(0, next.length - HISTORY_LIMIT);
  }
  return next;
};

let lastSerializedPayload: string | null = null;

const createSafeStorage = (): StateStorage => ({
  getItem: (name) => {
    try {
      const raw = window.localStorage.getItem(name);
      if (!raw) return null;
      JSON.parse(raw);
      lastSerializedPayload = raw;
      return raw;
    } catch {
      try {
        const broken = window.localStorage.getItem(name);
        if (broken) {
          window.localStorage.setItem(CORRUPT_BACKUP_KEY, broken);
        }
      } catch {
        // Ignore storage backup failure
      }
      return null;
    }
  },
  setItem: (name, value) => {
    if (value === lastSerializedPayload) return;
    lastSerializedPayload = value;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Ignore quota / private mode failures
    }
  },
  removeItem: (name) => {
    lastSerializedPayload = null;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore
    }
  },
});

const useTaskStore = create<TaskStore>()(
  persist(
    (set) => ({
      tasks: [createEmptyTask({ isNewlyCreated: false })],
      topNote: '',
      isRTL: false,
      isDarkMode: true,
      isPrivacyMode: false,
      isPrivacyRevealedAll: false,
      zoomLevel: 1,
      past: [],
      future: [],

      undo: () =>
        set((state) => {
          if (state.past.length === 0) return state;
          lastEditMeta = null;
          const previous = state.past[state.past.length - 1];
          const nextPast = state.past.slice(0, -1);
          const nextFuture = [...state.future, stripNewlyCreated(state.tasks)].slice(-HISTORY_LIMIT);
          return {
            tasks: ensureActiveTask(stripNewlyCreated(previous)),
            past: nextPast,
            future: nextFuture,
          };
        }),

      redo: () =>
        set((state) => {
          if (state.future.length === 0) return state;
          lastEditMeta = null;
          const next = state.future[state.future.length - 1];
          const nextFuture = state.future.slice(0, -1);
          const nextPast = pushPastSnapshot(state.past, state.tasks);
          return {
            tasks: ensureActiveTask(stripNewlyCreated(next)),
            past: nextPast,
            future: nextFuture,
          };
        }),

      addTask: (afterId, isSubItem = false) =>
        set((state) => {
          lastEditMeta = null;
          const newTask = createEmptyTask({ isSubItem: Boolean(isSubItem) });
          const index = state.tasks.findIndex((t) => t.id === afterId);
          const newTasks = [...state.tasks];

          if (index !== -1 && !state.tasks[index].isDone) {
            newTasks.splice(index + 1, 0, newTask);
          } else {
            const firstDoneIdx = newTasks.findIndex((t) => t.isDone);
            if (firstDoneIdx === -1) {
              newTasks.push(newTask);
            } else {
              newTasks.splice(firstDoneIdx, 0, newTask);
            }
          }

          return {
            tasks: newTasks,
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      setTaskSubItem: (id, isSubItem) =>
        set((state) => {
          const target = state.tasks.find((t) => t.id === id);
          if (!target || Boolean(target.isSubItem) === isSubItem) return state;
          lastEditMeta = null;
          return {
            tasks: state.tasks.map((t) =>
              t.id === id ? { ...t, isSubItem, isNewlyCreated: false } : t
            ),
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      updateTask: (id, rawContent) =>
        set((state) => {
          const content = rawContent.slice(0, MAX_TASK_CONTENT_LENGTH);
          const target = state.tasks.find((t) => t.id === id);
          if (!target || target.content === content) return state;

          const now = performance.now();
          const shouldCoalesce =
            lastEditMeta !== null &&
            lastEditMeta.taskId === id &&
            lastEditMeta.field === 'content' &&
            now - lastEditMeta.time <= COALESCE_WINDOW_MS;
          lastEditMeta = { taskId: id, field: 'content', time: now };

          return {
            tasks: state.tasks.map((t) =>
              t.id === id ? { ...t, content, isNewlyCreated: false } : t
            ),
            past: shouldCoalesce ? state.past : pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      setTopNote: (content) =>
        set((state) => {
          if (state.topNote === content) return state;
          return { topNote: content };
        }),

      updateTaskLabel: (id, label: TaskColor | '') =>
        set((state) => {
          const target = state.tasks.find((t) => t.id === id);
          if (!target || (target.label || '') === label) return state;

          const now = performance.now();
          const shouldCoalesce =
            lastEditMeta !== null &&
            lastEditMeta.taskId === id &&
            lastEditMeta.field === 'label' &&
            now - lastEditMeta.time <= COALESCE_WINDOW_MS;
          lastEditMeta = { taskId: id, field: 'label', time: now };

          return {
            tasks: state.tasks.map((t) => (t.id === id ? { ...t, label } : t)),
            past: shouldCoalesce ? state.past : pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      deleteTask: (id) =>
        set((state) => {
          if (!state.tasks.some((t) => t.id === id)) return state;
          lastEditMeta = null;
          const remaining = state.tasks.filter((t) => t.id !== id);
          return {
            tasks: ensureActiveTask(remaining),
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      convertToSectionAndAddTask: (id) =>
        set((state) => {
          const idx = state.tasks.findIndex((t) => t.id === id);
          if (idx === -1) return state;
          lastEditMeta = null;
          const nextTasks = [...state.tasks];
          nextTasks[idx] = {
            ...nextTasks[idx],
            isSection: true,
            isSubItem: false,
            isNewlyCreated: false,
          };
          nextTasks.splice(idx + 1, 0, createEmptyTask({ isSubItem: false }));
          return {
            tasks: nextTasks,
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      removeNewlyCreatedFlag: (id) =>
        set((state) => {
          const target = state.tasks.find((t) => t.id === id);
          if (!target || !target.isNewlyCreated) return state;
          return {
            tasks: state.tasks.map((t) =>
              t.id === id ? { ...t, isNewlyCreated: false } : t
            ),
          };
        }),

      reorderTasks: (activeId, overId) =>
        set((state) => {
          const oldIndex = state.tasks.findIndex((t) => t.id === activeId);
          const newIndex = state.tasks.findIndex((t) => t.id === overId);
          if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) {
            return state;
          }
          lastEditMeta = null;
          const newTasks = [...state.tasks];
          const [movedTask] = newTasks.splice(oldIndex, 1);
          newTasks.splice(newIndex, 0, movedTask);
          return {
            tasks: newTasks,
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      toggleTaskDone: (id) =>
        set((state) => {
          const taskIndex = state.tasks.findIndex((t) => t.id === id);
          if (taskIndex === -1) return state;
          lastEditMeta = null;
          const task = state.tasks[taskIndex];
          const remaining = state.tasks.filter((_, i) => i !== taskIndex);
          const nextIsDone = !task.isDone;
          const updatedTask: Task = {
            ...task,
            isDone: nextIsDone,
            isNewlyCreated: false,
            completedAt: nextIsDone ? new Date().toISOString() : null,
          };
          const incomplete = remaining.filter((t) => !t.isDone);
          const done = remaining.filter((t) => t.isDone);
          const nextTasks = nextIsDone
            ? ensureActiveTask([...incomplete, updatedTask, ...done])
            : [...incomplete, updatedTask, ...done];
          return {
            tasks: nextTasks,
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      prependTask: (rawText, customId) =>
        set((state) => {
          const text = String(rawText || '').trim().slice(0, MAX_TASK_CONTENT_LENGTH);
          if (!text) return state;
          lastEditMeta = null;
          const trimmedId = typeof customId === 'string' ? customId.trim() : '';
          const existingIds = new Set(state.tasks.map((t) => t.id));
          const id = trimmedId && !existingIds.has(trimmedId) ? trimmedId : generateId();
          const newTask = createEmptyTask({
            id,
            content: text,
            isNewlyCreated: false,
          });
          const activeOnly = state.tasks.filter((t) => !t.isDone);
          const doneOnly = state.tasks.filter((t) => t.isDone);
          if (
            activeOnly.length === 1 &&
            !activeOnly[0].content &&
            !activeOnly[0].isSection
          ) {
            return {
              tasks: [newTask, ...doneOnly],
              past: pushPastSnapshot(state.past, state.tasks),
              future: [],
            };
          }
          return {
            tasks: [newTask, ...state.tasks],
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      deleteTaskById: (taskId) =>
        set((state) => {
          const id = typeof taskId === 'string' ? taskId.trim() : '';
          if (!id || !state.tasks.some((t) => t.id === id)) return state;
          lastEditMeta = null;
          return {
            tasks: ensureActiveTask(state.tasks.filter((t) => t.id !== id)),
            past: pushPastSnapshot(state.past, state.tasks),
            future: [],
          };
        }),

      toggleDirection: () => set((state) => ({ isRTL: !state.isRTL })),

      toggleTheme: () => set((state) => ({ isDarkMode: !state.isDarkMode })),

      togglePrivacyMode: () =>
        set((state) => ({
          isPrivacyMode: !state.isPrivacyMode,
          isPrivacyRevealedAll: false,
        })),

      setPrivacyRevealedAll: (revealed) =>
        set((state) => {
          if (state.isPrivacyRevealedAll === revealed) return state;
          return { isPrivacyRevealedAll: revealed };
        }),

      zoomIn: () =>
        set((state) => {
          const next = clampZoom((state.zoomLevel || 1) + 0.1);
          return next === state.zoomLevel ? state : { zoomLevel: next };
        }),

      zoomOut: () =>
        set((state) => {
          const next = clampZoom((state.zoomLevel || 1) - 0.1);
          return next === state.zoomLevel ? state : { zoomLevel: next };
        }),

      resetZoom: () =>
        set((state) => (state.zoomLevel === 1 ? state : { zoomLevel: 1 })),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => createSafeStorage()),
      partialize: (state) => ({
        tasks: state.tasks,
        topNote: state.topNote,
        isRTL: state.isRTL,
        isDarkMode: state.isDarkMode,
        isPrivacyMode: state.isPrivacyMode,
        zoomLevel: state.zoomLevel,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<TaskStore>;
        return {
          ...currentState,
          tasks: persisted.tasks !== undefined ? sanitizeTasks(persisted.tasks) : currentState.tasks,
          topNote: typeof persisted.topNote === 'string' ? persisted.topNote : '',
          isRTL: typeof persisted.isRTL === 'boolean' ? persisted.isRTL : currentState.isRTL,
          isDarkMode: typeof persisted.isDarkMode === 'boolean' ? persisted.isDarkMode : currentState.isDarkMode,
          isPrivacyMode:
            typeof persisted.isPrivacyMode === 'boolean' ? persisted.isPrivacyMode : currentState.isPrivacyMode,
          isPrivacyRevealedAll: false,
          zoomLevel: typeof persisted.zoomLevel === 'number' ? clampZoom(persisted.zoomLevel) : currentState.zoomLevel,
        };
      },
    }
  )
);

if (typeof window !== 'undefined') {
  window.__myTodoPrependTask = (rawText: string, customId?: string) => {
    useTaskStore.getState().prependTask(rawText, customId);
  };
  window.__myTodoDeleteTask = (taskId?: string) => {
    useTaskStore.getState().deleteTaskById(taskId);
  };
}

export default useTaskStore;
