export type TaskColor =
  | 'red'
  | 'orange'
  | 'amber'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'pink';

export interface Task {
  id: string;
  content: string;
  isSection: boolean;
  isSubItem?: boolean;
  isNewlyCreated?: boolean;
  isDone?: boolean;
  completedAt?: string | null;
  createdAt: string;
  label?: TaskColor | '';
}

export interface TaskStore {
  tasks: Task[];
  topNote: string;
  isRTL: boolean;
  isDarkMode: boolean;
  isPrivacyMode: boolean;
  isPrivacyRevealedAll: boolean;
  zoomLevel: number;
  past: Task[][];
  future: Task[][];
  undo: () => void;
  redo: () => void;
  addTask: (afterId: string, isSubItem?: boolean) => void;
  setTaskSubItem: (id: string, isSubItem: boolean) => void;
  updateTask: (id: string, content: string) => void;
  setTopNote: (content: string) => void;
  updateTaskLabel: (id: string, label: TaskColor | '') => void;
  deleteTask: (id: string) => void;
  convertToSectionAndAddTask: (id: string) => void;
  removeNewlyCreatedFlag: (id: string) => void;
  reorderTasks: (activeId: string, overId: string) => void;
  toggleTaskDone: (id: string) => void;
  prependTask: (rawText: string, customId?: string) => void;
  deleteTaskById: (taskId?: string) => void;
  toggleDirection: () => void;
  toggleTheme: () => void;
  togglePrivacyMode: () => void;
  setPrivacyRevealedAll: (revealed: boolean) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}
