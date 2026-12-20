import { useEffect, useRef, RefObject } from 'react';
import clsx from 'clsx';
import useTaskStore from '../store';
import { TOP_NOTE_LAYOUT, useTopNoteGesture } from '../hooks/useTopNoteGesture';

interface TopNoteDrawerProps {
  pageScrollRef: RefObject<HTMLDivElement>;
  todoSectionRef: RefObject<HTMLDivElement>;
  isDraggingAny: boolean;
  onOpenStateChange?: (isOpen: boolean) => void;
  onFocusStateChange?: (isFocused: boolean) => void;
}

export default function TopNoteDrawer({
  pageScrollRef,
  todoSectionRef,
  isDraggingAny,
  onOpenStateChange,
  onFocusStateChange,
}: TopNoteDrawerProps) {
  const topNote = useTaskStore((s) => s.topNote);
  const setTopNote = useTaskStore((s) => s.setTopNote);
  const isPrivacyMode = useTaskStore((s) => s.isPrivacyMode);
  const isPrivacyRevealedAll = useTaskStore((s) => s.isPrivacyRevealedAll);
  const setPrivacyRevealedAll = useTaskStore((s) => s.setPrivacyRevealedAll);

  const drawerRef = useRef<HTMLDivElement>(null);
  const mirrorWrapRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const pillButtonRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const hasNoteContent = topNote.trim().length > 0;

  const { isOpen, openNote, closeNote } = useTopNoteGesture({
    pageScrollRef,
    todoSectionRef,
    drawerRef,
    mirrorWrapRef,
    contentRef,
    pillRef,
    pillButtonRef,
    textareaRef,
    isDraggingAny,
    hasNoteContent,
    onOpenStateChange,
  });

  // Keyboard toggle (Cmd/Ctrl + .) and global Escape when note is open
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'Period') {
        e.preventDefault();
        if (isOpen) {
          closeNote(true);
        } else {
          openNote();
        }
        return;
      }
      if (e.key === 'Escape' && isOpen && document.activeElement !== textareaRef.current) {
        e.preventDefault();
        setPrivacyRevealedAll(false);
        closeNote(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [closeNote, isOpen, openNote, setPrivacyRevealedAll]);

  const isRedacted = Boolean(isPrivacyMode && !isPrivacyRevealedAll && hasNoteContent);
  const lineCount = Math.max(1, Math.min(4, topNote.split('\n').filter((l) => l.trim()).length));
  const skeletonWidths = [68, 52, 76, 40].slice(0, lineCount);

  return (
    <>
      {/* Fixed floating top detent pill (anchored to window top, never scrolls away) */}
      <button
        ref={pillButtonRef}
        type="button"
        data-no-drag
        aria-label={isOpen ? 'Close quick note' : 'Open quick note'}
        aria-expanded={isOpen}
        aria-controls="top-note-drawer"
        title={isOpen ? 'Close note (⌘.)' : 'Open quick note (⌘.)'}
        onClick={() => {
          if (isOpen) {
            closeNote(false);
          } else {
            openNote();
          }
        }}
        className="group/pill fixed top-0 left-1/2 -translate-x-1/2 z-40 h-8 px-6 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 rounded-full"
      >
        <span
          ref={pillRef}
          className={clsx(
            'block h-[3px] w-6 rounded-full origin-center',
            'bg-gray-400/80 dark:bg-gray-400/80 group-hover/pill:!opacity-70',
            'data-[detent=true]:bg-gray-700 dark:data-[detent=true]:bg-white'
          )}
        />
      </button>

      {/* Collapsible blank note canvas above the todo list — NO internal scroll, recessed darker surface */}
      <section
        id="top-note-drawer"
        ref={drawerRef}
        aria-label="Quick note"
        aria-hidden={!isOpen}
        className={clsx(
          'relative w-full overflow-hidden flex flex-col bg-gray-100/85 dark:bg-[#121a23]',
          !isOpen && 'pointer-events-none'
        )}
      >
        {/* Top traffic-lights safe zone (draggable to move macOS window) */}
        <div
          style={{ height: `${TOP_NOTE_LAYOUT.TOP_SAFE_PX}px` }}
          className="flex-shrink-0 w-full"
        />

        {/* Clean, simple blank note writing surface (unbounded natural height) */}
        <div
          data-no-drag
          onClick={(e) => {
            if (!isOpen) return;
            if (e.target === e.currentTarget) {
              textareaRef.current?.focus({ preventScroll: true });
            }
          }}
          className="px-5 pb-4 cursor-text"
        >
          <div ref={contentRef}>
            <div
              ref={mirrorWrapRef}
              className="group/note relative grid grid-cols-[minmax(0,1fr)] min-h-[120px] w-full"
            >
              {/* Invisible mirror guarantees instant, flicker-free unbounded auto-grow */}
              <div
                aria-hidden="true"
                dir="auto"
                style={{ unicodeBidi: 'plaintext' }}
                className="col-start-1 row-start-1 min-w-0 invisible whitespace-pre-wrap [overflow-wrap:anywhere] text-[15px] leading-relaxed min-h-[120px] py-1 pointer-events-none select-none"
              >
                {topNote ? (topNote.endsWith('\n') ? `${topNote} ` : topNote) : ' '}
              </div>

              <textarea
                ref={textareaRef}
                data-no-drag
                data-top-note-input
                aria-label="Quick note"
                dir="auto"
                style={{ unicodeBidi: 'plaintext' }}
                value={topNote}
                readOnly={!isOpen}
                tabIndex={isOpen ? 0 : -1}
                spellCheck={false}
                onMouseDown={() => {
                  if (isPrivacyMode && !isPrivacyRevealedAll) {
                    setPrivacyRevealedAll(true);
                  }
                }}
                onFocus={() => onFocusStateChange?.(true)}
                onBlur={() => onFocusStateChange?.(false)}
                onChange={(e) => {
                  if (isPrivacyMode && !isPrivacyRevealedAll) {
                    setPrivacyRevealedAll(true);
                  }
                  setTopNote(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setPrivacyRevealedAll(false);
                    closeNote(true);
                  }
                }}
                className={clsx(
                  'peer col-start-1 row-start-1 w-full h-full min-w-0 min-h-[120px] resize-none overflow-hidden bg-transparent outline-none py-1 text-[15px] leading-relaxed [overflow-wrap:anywhere] text-gray-800 dark:text-gray-100/95 transition-opacity duration-200',
                  isRedacted && 'opacity-0 select-none group-hover/note:opacity-100 focus:opacity-100'
                )}
              />

              {isRedacted && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 py-2.5 flex flex-col gap-3 group-hover/note:opacity-0 peer-focus:opacity-0 transition-opacity duration-200 ease-out"
                >
                  {skeletonWidths.map((w, idx) => (
                    <div
                      key={idx}
                      style={{ width: `${w}%` }}
                      className="h-[11px] rounded-[5px] bg-slate-200/80 dark:bg-slate-700/50"
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
