import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import useTaskStore from '../store';

interface NoteModalProps {
  isOpen: boolean;
  note: string;
  onClose: () => void;
  onSave: (note: string) => void;
}

export default function NoteModal({ isOpen, note, onClose, onSave }: NoteModalProps) {
  const { isRTL } = useTaskStore();
  const [content, setContent] = useState(note);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setContent(note);
  }, [note, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }, [isOpen]);

  const commitAndClose = () => {
    if (content !== note) {
      onSave(content);
    }
    onClose();
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      data-no-drag
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          commitAndClose();
        }
      }}
      className="fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-center justify-center z-[9999]"
    >
      <div
        data-no-drag
        dir={isRTL ? 'rtl' : 'ltr'}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white/95 dark:bg-[#1e2a37]/95 backdrop-blur-md rounded-2xl shadow-2xl border border-gray-200/70 dark:border-white/[0.08] w-80 max-w-[88vw] px-4 pt-3.5 pb-2.5"
      >
        <textarea
          ref={textareaRef}
          dir="auto"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
              e.preventDefault();
              commitAndClose();
            }
          }}
          placeholder={isRTL ? 'یادداشت...' : 'Write a note...'}
          className="w-full h-28 bg-transparent text-sm leading-relaxed text-gray-800 dark:text-gray-100 placeholder-gray-400/60 dark:placeholder-gray-500/60 outline-none resize-none"
        />
        <div className="flex items-center justify-between pt-1.5 border-t border-gray-100 dark:border-white/[0.05] text-xs text-gray-400 dark:text-gray-500">
          {content.trim() ? (
            <button
              type="button"
              onClick={() => {
                onSave('');
                onClose();
              }}
              className="px-1.5 py-0.5 rounded hover:text-red-400 transition-colors"
            >
              {isRTL ? 'حذف' : 'Clear'}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={commitAndClose}
            className="px-2 py-0.5 rounded text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] font-medium transition-colors"
          >
            {isRTL ? 'تایید' : 'Done'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
