export interface Task {
  id: string;
  content: string;
  isSection: boolean;
  isSubItem?: boolean;
  isNewlyCreated?: boolean;
  isDone?: boolean;
  completedAt?: string | null;
  createdAt: string;
  note?: string;
  label?: string;
}

export interface TaskStore {
  tasks: Task[];
  isRTL: boolean;
  isDarkMode: boolean;
  isPrivacyMode: boolean;
  isPrivacyRevealedAll: boolean;
  isSoundEnabled: boolean;
  zoomLevel: number;
  history: Task[][];
  historyIndex: number;
  isMarkedTasksExpanded: boolean;
  saveToHistory: () => void;
  undo: () => void;
  addTask: (afterId: string, isSubItem?: boolean) => void;
  setTaskSubItem: (id: string, isSubItem: boolean) => void;
  updateTask: (id: string, content: string) => void;
  updateTaskNote: (id: string, note: string) => void;
  updateTaskLabel: (id: string, label: string) => void;
  deleteTask: (id: string) => void;
  convertToSection: (id: string) => void;
  removeNewlyCreatedFlag: (id: string) => void;
  reorderTasks: (activeId: string, overId: string) => void;
  toggleTaskDone: (id: string) => void;
  toggleDirection: () => void;
  toggleTheme: () => void;
  togglePrivacyMode: () => void;
  setPrivacyRevealedAll: (revealed: boolean) => void;
  toggleSound: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleMarkedTasksExpanded: () => void;
  isBeforeFirstSection: (taskId: string) => boolean;
}
