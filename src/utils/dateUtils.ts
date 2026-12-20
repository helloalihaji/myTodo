import { Task } from '../types';

const shortDateFormatterEn = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

const shortDateFormatterFa = new Intl.DateTimeFormat('fa-IR', {
  month: 'short',
  day: 'numeric',
});

const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export const toPersianDigits = (value: number | string): string =>
  String(value).replace(/\d/g, (d) => persianDigits[Number(d)] ?? d);

export const formatShortDate = (dateString: string, isRTL = false): string => {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return (isRTL ? shortDateFormatterFa : shortDateFormatterEn).format(date);
};

export const getRelativeTimeGroup = (dateString: string, isRTL = false): string => {
  if (!dateString) return isRTL ? 'نامشخص' : 'Unknown';

  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return isRTL ? 'نامشخص' : 'Unknown';

  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const taskUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.max(0, Math.round((todayUtc - taskUtc) / 86_400_000));

  if (isRTL) {
    if (diffDays === 0) return 'امروز';
    if (diffDays === 1) return 'دیروز';
    if (diffDays <= 6) return `${toPersianDigits(diffDays)} روز پیش`;

    const diffWeeks = Math.floor(diffDays / 7);
    if (diffWeeks === 1) return 'هفته گذشته';
    if (diffWeeks <= 4) return `${toPersianDigits(diffWeeks)} هفته پیش`;

    const diffMonths = Math.max(1, Math.floor(diffDays / 30));
    if (diffMonths === 1) return 'ماه گذشته';
    return `${toPersianDigits(diffMonths)} ماه پیش`;
  }

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 6) return `${diffDays} days ago`;

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks === 1) return 'Last week';
  if (diffWeeks <= 4) return `${diffWeeks} weeks ago`;

  const diffMonths = Math.max(1, Math.floor(diffDays / 30));
  if (diffMonths === 1) return 'Last month';
  return `${diffMonths} months ago`;
};

const getGroupRank = (dateString: string | null | undefined): number => {
  if (!dateString) return Number.MAX_SAFE_INTEGER;
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return Number.MAX_SAFE_INTEGER;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const taskUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.max(0, Math.round((todayUtc - taskUtc) / 86_400_000));
};

export const groupTasksByRelativeDate = (
  tasks: Task[],
  dateField: 'createdAt' | 'completedAt' = 'createdAt',
  isRTL = false
): [string, Task[]][] => {
  const groups = new Map<string, { rank: number; tasks: Task[] }>();

  tasks.forEach((task) => {
    const dateToUse = dateField === 'completedAt' ? task.completedAt || task.createdAt : task.createdAt;
    const label = getRelativeTimeGroup(dateToUse, isRTL);
    const rank = getGroupRank(dateToUse);
    const existing = groups.get(label);
    if (existing) {
      existing.rank = Math.min(existing.rank, rank);
      existing.tasks.push(task);
    } else {
      groups.set(label, { rank, tasks: [task] });
    }
  });

  return Array.from(groups.entries())
    .sort(([, a], [, b]) => a.rank - b.rank)
    .map(([label, entry]) => [label, entry.tasks]);
};
