import React, { memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { GripVertical, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import useTaskStore from '../store';
import { Task } from '../types';

interface SectionDividerItemProps {
  task: Task;
  isAnyDragging?: boolean;
}

const SectionDividerItem = memo(function SectionDividerItem({
  task,
  isAnyDragging = false,
}: SectionDividerItemProps) {
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });

  const outerStyle: React.CSSProperties = {
    transform: transform ? `translate3d(0px, ${Math.round(transform.y)}px, 0)` : undefined,
    transition: isDragging ? 'none' : transition,
    zIndex: isDragging ? 50 : undefined,
    willChange: isDragging || Boolean(transform) ? 'transform' : undefined,
  };

  return (
    <div ref={setNodeRef} style={outerStyle} role="listitem" className="relative">
      <div
        className={clsx(
          'group flex items-center gap-1.5 py-1.5 px-1 mt-1 first:mt-0 rounded-lg border border-transparent transition-[background-color,border-color,box-shadow,opacity] duration-150',
          isDragging
            ? 'bg-white dark:bg-[#1e2a38] border-gray-200/70 dark:border-white/[0.08] shadow-lg shadow-black/10 dark:shadow-black/40 scale-[1.015]'
            : isAnyDragging && 'opacity-70'
        )}
      >
        <div
          data-no-drag
          aria-label="Reorder section divider"
          {...attributes}
          {...listeners}
          className={clsx(
            'cursor-grab active:cursor-grabbing p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70',
            isDragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          )}
        >
          <GripVertical className="w-4 h-4 text-gray-400 dark:text-gray-400" aria-hidden="true" />
        </div>
        <div className="flex-1 flex items-center">
          <div className="h-[1px] flex-1 bg-gray-200 dark:bg-gray-700/80" />
        </div>
        <button
          type="button"
          data-no-drag
          aria-label="Delete section divider"
          onClick={() => deleteTask(task.id)}
          className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-opacity text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});

export default SectionDividerItem;
