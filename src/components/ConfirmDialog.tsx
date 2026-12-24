import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#041D3D]/55 backdrop-blur-[1px] overflow-y-auto overscroll-contain p-3 sm:p-4">
      <div className="min-h-full flex items-end sm:items-center justify-center">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/80 shadow-[0_24px_50px_rgba(4,29,61,0.22)] p-5 sm:p-6 max-h-[calc(100dvh-1.5rem)] overflow-y-auto">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl app-icon-rose text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-bold text-[#071E3D]">{title}</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed break-words">{description}</p>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={onConfirm}
              className="px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-xl hover:bg-red-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 shadow-sm cursor-pointer"
            >
              {loading ? 'Processing...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
