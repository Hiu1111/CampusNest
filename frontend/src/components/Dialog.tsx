import { useEffect, useRef, type ReactNode } from "react";

/** Fills the screen on phones. Escape closes it, and focus stays inside. */
export function Dialog(props: { title: string; onClose: () => void; width: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose(); // outside the panel
      }}
      className={`m-0 h-dvh max-h-none w-screen max-w-none animate-rise bg-paper p-0 text-ink backdrop:bg-ink/50 sm:m-auto sm:h-auto sm:max-h-[92dvh] sm:rounded-panel sm:shadow-float ${props.width}`}
    >
      <div className="flex min-h-full flex-col">
        <div className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-line bg-card px-4 py-2.5 sm:px-6">
          <h2 id="dialog-title" className="heading min-w-0 leading-snug">
            {props.title}
          </h2>
          <button type="button" className="btn-secondary shrink-0" onClick={props.onClose}>
            Close
          </button>
        </div>
        <div className="flex-1">{props.children}</div>
        {props.footer && (
          <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-line bg-card px-4 py-3 sm:px-6">
            {props.footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
