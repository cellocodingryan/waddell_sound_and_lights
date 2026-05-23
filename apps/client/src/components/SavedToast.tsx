type SavedToastProps = {
  message: string | null;
};

export function SavedToast({ message }: SavedToastProps) {
  if (!message) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-[100] flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className="animate-saved-toast rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-4 py-2 text-sm text-emerald-100 shadow-2xl shadow-black/30 backdrop-blur-xl"
      >
        {message}
      </div>
    </div>
  );
}
