import React, { useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import TaskItem from './TaskItem';
import { Task } from '../types';

interface TaskGroupProps {
  title: string;
  tasks: Task[];
  taskRefs: React.MutableRefObject<Record<string, HTMLInputElement>>;
  onFocusPrevious: (taskId: string) => void;
  onFocusNext: (taskId: string) => void;
  onDragEnd: (event: DragEndEvent) => void;
  isRTL?: boolean;
}

export default function TaskGroup({
  title,
  tasks,
  taskRefs,
  onFocusPrevious,
  onFocusNext,
  onDragEnd,
}: TaskGroupProps) {
  const [isDraggingAny, setIsDraggingAny] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 2,
      },
    })
  );

  return (
    <div className="mb-5">
      <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 mb-2 px-1">
        {title} ({tasks.length})
      </h3>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => setIsDraggingAny(true)}
        onDragCancel={() => setIsDraggingAny(false)}
        onDragEnd={(e) => {
          setIsDraggingAny(false);
          onDragEnd(e);
        }}
      >
        <SortableContext
          items={tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-0.5">
            {tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                isAnyDragging={isDraggingAny}
                onFocusPrevious={() => onFocusPrevious(task.id)}
                onFocusNext={() => onFocusNext(task.id)}
                ref={(el) => {
                  if (el) {
                    taskRefs.current[task.id] = el;
                  }
                }}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
