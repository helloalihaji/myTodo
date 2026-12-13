import { Task } from '../types';

export const getRelativeTimeGroup = (dateString: string, isRTL = false): string => {
  if (!dateString) return isRTL ? 'نامشخص' : 'Unknown';

  const date = new Date(dateString);
  if (isNaN(date.getTime())) return isRTL ? 'نامشخص' : 'Unknown';

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const taskDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const diffTime = today.getTime() - taskDate.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (isRTL) {
    if (diffDays === 0) return 'امروز';
    if (diffDays === 1) return 'دیروز';
    if (diffDays <= 6) return `${diffDays} روز پیش`;

    const diffWeeks = Math.floor(diffDays / 7);
    if (diffWeeks === 1) return 'هفته گذشته';
    if (diffWeeks <= 4) return `${diffWeeks} هفته پیش`;

    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths === 1) return 'ماه گذشته';
    return `${diffMonths} ماه پیش`;
  }

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 6) return `${diffDays} days ago`;

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks === 1) return 'Last week';
  if (diffWeeks <= 4) return `${diffWeeks} weeks ago`;

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) return 'Last month';
  return `${diffMonths} months ago`;
};

export const groupTasksByRelativeDate = (
  tasks: Task[],
  dateField: 'createdAt' | 'completedAt' = 'createdAt',
  isRTL = false
): [string, Task[]][] => {
  const groups: Record<string, Task[]> = {};

  tasks.forEach((task) => {
    const dateToUse = dateField === 'completedAt' ? task.completedAt : task.createdAt;
    const group = getRelativeTimeGroup(dateToUse || task.createdAt, isRTL);
    if (!groups[group]) {
      groups[group] = [];
    }
    groups[group].push(task);
  });

  const sortedGroups = Object.entries(groups).sort(([a], [b]) => {
    const order = isRTL
      ? [
          'امروز',
          'دیروز',
          '2 روز پیش',
          '3 روز پیش',
          '4 روز پیش',
          '5 روز پیش',
          '6 روز پیش',
          'هفته گذشته',
          '2 هفته پیش',
          '3 هفته پیش',
          '4 هفته پیش',
          'ماه گذشته',
        ]
      : [
          'Today',
          'Yesterday',
          '2 days ago',
          '3 days ago',
          '4 days ago',
          '5 days ago',
          '6 days ago',
          'Last week',
          '2 weeks ago',
          '3 weeks ago',
          '4 weeks ago',
          'Last month',
        ];

    const aIndex = order.indexOf(a);
    const bIndex = order.indexOf(b);

    if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
    if (aIndex !== -1) return -1;
    if (bIndex !== -1) return 1;

    const monthRegex = isRTL ? /(\d+) ماه پیش/ : /(\d+) months ago/;
    const aMatch = a.match(monthRegex);
    const bMatch = a.match(monthRegex);
    if (aMatch && bMatch) {
      return parseInt(aMatch[1], 10) - parseInt(bMatch[1], 10);
    }

    return a.localeCompare(b);
  });

  return sortedGroups;
};
