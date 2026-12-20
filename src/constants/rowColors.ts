import { TaskColor } from '../types';

export interface RowColorOption {
  value: TaskColor;
  label: string;
  dot: string;
  text: string;
}

export const ROW_COLORS: RowColorOption[] = [
  { value: 'red', label: 'Red', dot: 'bg-red-400', text: 'text-red-500 dark:text-red-400' },
  { value: 'orange', label: 'Orange', dot: 'bg-orange-400', text: 'text-orange-500 dark:text-orange-400' },
  { value: 'amber', label: 'Amber', dot: 'bg-amber-400', text: 'text-amber-500 dark:text-amber-400' },
  { value: 'yellow', label: 'Yellow', dot: 'bg-yellow-300', text: 'text-yellow-600 dark:text-yellow-300' },
  { value: 'green', label: 'Green', dot: 'bg-emerald-400', text: 'text-emerald-600 dark:text-emerald-400' },
  { value: 'teal', label: 'Teal', dot: 'bg-teal-400', text: 'text-teal-600 dark:text-teal-400' },
  { value: 'cyan', label: 'Cyan', dot: 'bg-cyan-400', text: 'text-cyan-600 dark:text-cyan-400' },
  { value: 'blue', label: 'Blue', dot: 'bg-blue-400', text: 'text-blue-500 dark:text-blue-400' },
  { value: 'purple', label: 'Purple', dot: 'bg-purple-400', text: 'text-purple-500 dark:text-purple-400' },
  { value: 'pink', label: 'Pink', dot: 'bg-pink-400', text: 'text-pink-500 dark:text-pink-400' },
];

export const ALL_COLOR_VALUES: Array<TaskColor | ''> = ['', ...ROW_COLORS.map((c) => c.value)];
export const MID_COLOR_INDEX = (ALL_COLOR_VALUES.length - 1) / 2;
export const COLOR_STEP_PX = 20;

export const ROW_COLOR_MAP: Record<TaskColor, RowColorOption> = Object.fromEntries(
  ROW_COLORS.map((c) => [c.value, c])
) as Record<TaskColor, RowColorOption>;

export const isValidTaskColor = (value: unknown): value is TaskColor =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROW_COLOR_MAP, value);
