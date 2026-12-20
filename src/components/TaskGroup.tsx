import { memo } from 'react';
import TaskItem from './TaskItem';
import { Task } from '../types';

interface TaskGroupProps {
  title: string;
  tasks: Task[];
  registerTaskRef: (taskId: string, el: HTMLInputElement | null) => void;
  onFocusPrevious: (taskId: string) => void;
  onFocusNext: (taskId: string) => void;
  onDeleteFocus: (taskId: string) => void;
}

const TaskGroup = memo(function TaskGroup({
  title,
  tasks,
  registerTaskRef,
  onFocusPrevious,
  onFocusNext,
  onDeleteFocus,
}: TaskGroupProps) {
  return (
    <div className="mb-5 last:mb-1">
      <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 mb-2 px-1">
        {title} ({tasks.length})
      </h3>
      <div role="list" className="space-y-0.5">
        {tasks.map((task) => (
          <TaskItem
            key={task.id}
            task={task}
            isSortable={false}
            onFocusPrevious={onFocusPrevious}
            onFocusNext={onFocusNext}
            onDeleteFocus={onDeleteFocus}
            ref={(el) => registerTaskRef(task.id, el)}
          />
        ))}
      </div>
    </div>
  );
});

export default TaskGroup;
