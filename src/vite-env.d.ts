/// <reference types="vite/client" />

export type HapticStyle = 'selection' | 'light' | 'medium';

export interface WebkitMessageHandlers {
  storage?: { postMessage: (payload: string) => void };
  theme?: { postMessage: (isDark: boolean) => void };
  windowDrag?: { postMessage: (start: boolean) => void };
  zoom?: { postMessage: (scale: number) => void };
  haptic?: { postMessage: (style: HapticStyle) => void };
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: WebkitMessageHandlers;
    };
    __myTodoPrependTask?: (rawText: string, customId?: string) => void;
    __myTodoDeleteTask?: (taskId?: string) => void;
  }
}
