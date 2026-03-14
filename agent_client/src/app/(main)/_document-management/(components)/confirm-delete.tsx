import { createPortal } from "react-dom";

interface ConfirmDialogProps {
  cls: string;
  title: string;
  message: string;
  warning?: string;
  btnLabel: string;
  isOpen: boolean;
  onClose: () => void;
  onDelete: () => void;
}

export default function ConfirmDialog({
  cls,
  title,
  message,
  warning,
  btnLabel,
  isOpen,
  onClose,
  onDelete,
}: ConfirmDialogProps) {
  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
    >
      <div className="bg-base-100 rounded-lg shadow-xl w-full max-w-md border border-base-300">
        <div className="p-5">
          <h3 id="dialog-title" className="text-lg font-semibold">
            {title}
          </h3>

          <p className="mt-2 text-sm text-base-content">
            {message}
          </p>

          {warning && (
            <p className="mt-2 text-sm text-red-600 font-medium">
              {warning}
            </p>
          )}

          <div className="mt-6 flex justify-end gap-2">
            <button
              className="btn bg-base-200 hover:bg-base-300"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              className={cls}
              onClick={onDelete}
            >
              {btnLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
