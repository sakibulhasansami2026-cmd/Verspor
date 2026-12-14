import { useEffect, useMemo, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { buildBatchTagFixes, type ProposedTagFix } from '../core/tagCleaner';
import type { Track } from '../core/types';

interface BatchTagFixModalProps {
  open: boolean;
  tracks: Track[];
  accentColor: string;
  accentInkColor: string;
  onClose: () => void;
  onApplyFixes: (fixes: ProposedTagFix[]) => void;
}

export function BatchTagFixModal({
  open,
  tracks,
  accentColor,
  accentInkColor,
  onClose,
  onApplyFixes,
}: BatchTagFixModalProps) {
  const proposals = useMemo(() => (open ? buildBatchTagFixes(tracks) : []), [open, tracks]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!open) return;
    setSelectedIds(new Set(proposals.map((p) => p.trackId)));
  }, [open, proposals]);

  if (!open) return null;

  const allSelected = proposals.length > 0 && selectedIds.size === proposals.length;

  const toggleTrack = (trackId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(proposals.map((p) => p.trackId)));
    }
  };

  const handleApply = () => {
    const chosen = proposals.filter((p) => selectedIds.has(p.trackId));
    if (chosen.length === 0) return;
    onApplyFixes(chosen);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-tag-fix-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 px-4 py-6 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vesper-glass vesper-glass-modal flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-2xl text-slate-900 dark:text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="h-5 w-5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="batch-tag-fix-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-zinc-50 truncate"
              >
                Batch Tag Auto-Fix
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                Clean underscores, `[FLAC]` / `[24bit]` clutter, leading track numbers & split &ldquo;Artist - Title&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close batch tag fixer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {proposals.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                Your library tags already look clean!
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                No filename clutter, underscores, or unsplit Artist-Title tags were detected across {tracks.length} tracks.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-zinc-300">
                <span>
                  Found <strong>{proposals.length}</strong> tracks to clean ({selectedIds.size} selected)
                </span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="font-semibold hover:underline"
                  style={{ color: accentColor }}
                >
                  {allSelected ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="space-y-2.5">
                {proposals.map((fix) => {
                  const checked = selectedIds.has(fix.trackId);
                  return (
                    <button
                      key={fix.trackId}
                      type="button"
                      onClick={() => toggleTrack(fix.trackId)}
                      style={checked ? { borderColor: `${accentColor}66` } : undefined}
                      className="flex w-full items-start gap-3 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/25 p-3 text-left transition-colors hover:bg-slate-100/80 dark:hover:bg-white/[0.04]"
                    >
                      <div
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                          checked ? 'border-transparent text-white' : 'border-slate-300 dark:border-white/25'
                        }`}
                        style={checked ? { backgroundColor: accentColor } : undefined}
                      >
                        {checked && <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {fix.reasons.map((r) => (
                            <span
                              key={r}
                              className="rounded-md bg-slate-200/75 dark:bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:text-zinc-300"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-xs">
                          <div className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">
                            <div className="text-[10px] font-semibold uppercase opacity-75">Before</div>
                            <div className="truncate font-medium">{fix.before.title}</div>
                            <div className="truncate text-[11px] opacity-80">
                              {fix.before.artist} · {fix.before.album}
                            </div>
                          </div>
                          <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">
                            <div className="text-[10px] font-semibold uppercase opacity-75">After</div>
                            <div className="truncate font-medium">{fix.after.title}</div>
                            <div className="truncate text-[11px] opacity-80">
                              {fix.after.artist} · {fix.after.album}
                            </div>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 dark:border-white/[0.08] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
          >
            Cancel
          </button>
          {proposals.length > 0 && (
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleApply}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="min-h-[40px] rounded-xl px-5 text-xs font-semibold shadow hover:opacity-90 disabled:opacity-50"
            >
              Apply {selectedIds.size} Fixes
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
