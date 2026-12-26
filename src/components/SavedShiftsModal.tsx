import { useEffect, useState } from 'react';
import { X, Cloud, Trash2, Archive, FolderOpen, LogOut, Save, Loader2 } from 'lucide-react';
import {
  archiveShift,
  deleteShift,
  listUserShifts,
  type SavedShiftSummary,
} from '../lib/firestoreShifts';
import { useFirebaseAuth } from './FirebaseProvider';

interface SavedShiftsModalProps {
  open: boolean;
  activeShiftId: string | null;
  currentDatasetLabel: string;
  onClose: () => void;
  onSaveCurrent: (shiftLabel: string) => Promise<void>;
  onLoadShift: (shiftId: string) => Promise<void>;
  onShiftDeletedOrArchived: (shiftId: string) => void;
}

export function SavedShiftsModal({
  open,
  activeShiftId,
  currentDatasetLabel,
  onClose,
  onSaveCurrent,
  onLoadShift,
  onShiftDeletedOrArchived,
}: SavedShiftsModalProps) {
  const { user, authReady, authBusy, authError, signInWithGoogle, signOutUser, clearAuthError } =
    useFirebaseAuth();

  const [shifts, setShifts] = useState<SavedShiftSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [labelInput, setLabelInput] = useState(currentDatasetLabel);

  useEffect(() => {
    setLabelInput(currentDatasetLabel);
  }, [currentDatasetLabel, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const refreshList = async () => {
    if (!user) {
      setShifts([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await listUserShifts();
      setShifts(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved shifts from Firestore.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && authReady && user) {
      void refreshList();
    } else if (!user) {
      setShifts([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, authReady, user?.uid]);

  if (!open) return null;

  const handleSave = async () => {
    if (!user) return;
    setActionBusy('save');
    setError(null);
    try {
      await onSaveCurrent(labelInput.trim() || currentDatasetLabel);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save shift snapshot.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleLoad = async (shiftId: string) => {
    setActionBusy(`load:${shiftId}`);
    setError(null);
    try {
      await onLoadShift(shiftId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shift snapshot.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleArchive = async (shiftId: string) => {
    setActionBusy(`arch:${shiftId}`);
    setError(null);
    try {
      await archiveShift(shiftId);
      onShiftDeletedOrArchived(shiftId);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive shift.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async (shiftId: string) => {
    setActionBusy(`del:${shiftId}`);
    setError(null);
    try {
      await deleteShift(shiftId);
      onShiftDeletedOrArchived(shiftId);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete shift.');
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Shifts and Cloud Sync"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-[#DDE3EA] rounded-lg w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E8EDF2] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cloud className="w-5 h-5 text-[#0F3D5E] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Saved ICU Shifts &amp; Cross-Device Sync
              </h2>
              <p className="text-xs text-[#5B6B7F]">
                Pseudonymized telemetry only — raw PII is scrubbed before any cloud write.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close saved shifts dialog"
            className="p-2 text-[#475569] hover:bg-[#F0F3F6] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {(error || authError) && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-md px-3.5 py-2.5 text-xs text-[#991B1B] flex items-start justify-between gap-2">
              <span className="break-words">{error || authError}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  clearAuthError();
                }}
                className="text-[#991B1B] font-semibold cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {!authReady ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#5B6B7F]">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Checking sign-in status…</span>
            </div>
          ) : !user ? (
            <div className="border border-[#DDE3EA] rounded-md p-6 text-center space-y-3 bg-[#F8FAFC]">
              <Cloud className="w-8 h-8 text-[#0F3D5E] mx-auto" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Sign in with Google to save shifts across devices
              </h3>
              <p className="text-xs text-[#475569] max-w-md mx-auto leading-relaxed">
                Your local console keeps working offline with browser storage. Sign in to store pseudonymized shift snapshots, care-bundle sign-offs, and pharmacist audits in Firestore.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] disabled:opacity-60 cursor-pointer"
              >
                {authBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <>
              {/* Account Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-[#0F172A]">
                    {user.displayName || 'ICU Clinician'}
                  </span>
                  {user.email && (
                    <span className="text-[#5B6B7F] ml-2 break-all">{user.email}</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] border border-[#CBD5E1] bg-white rounded cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>

              {/* Save Current Shift */}
              <section className="border border-[#DDE3EA] rounded-md p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5B6B7F]">
                  Save Current Grid Snapshot
                </h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={labelInput}
                    onChange={(e) => setLabelInput(e.target.value)}
                    placeholder="Shift label (e.g., Night Shift 25 Dec)"
                    aria-label="Shift label"
                    maxLength={120}
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F3D5E]/20 focus:border-[#0F3D5E]"
                  />
                  <button
                    type="button"
                    disabled={actionBusy === 'save'}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {actionBusy === 'save' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{activeShiftId ? 'Update Saved Shift' : 'Save New Shift'}</span>
                  </button>
                </div>
              </section>

              {/* Saved Shifts List */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5B6B7F]">
                    Your Cloud Shifts ({shifts.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => void refreshList()}
                    className="text-xs text-[#0F3D5E] hover:underline cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {loading ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#5B6B7F]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading shifts…</span>
                  </div>
                ) : shifts.length === 0 ? (
                  <p className="text-xs text-[#5B6B7F] border border-[#E2E8F0] rounded-md px-4 py-5 text-center">
                    No saved shifts yet. Save the current grid above to sync across devices.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2E8F0] border border-[#DDE3EA] rounded-md">
                    {shifts.map((s) => {
                      const isActive = s.id === activeShiftId;
                      return (
                        <div
                          key={s.id}
                          className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                            isActive ? 'bg-[#EAF1F6]/60' : 'hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[#0F172A] truncate">
                                {s.shiftLabel}
                              </span>
                              {isActive && (
                                <span className="text-[10px] font-mono font-semibold text-[#0F3D5E]">
                                  ACTIVE
                                </span>
                              )}
                              {s.status === 'archived' && (
                                <span className="text-[10px] font-mono font-semibold text-[#64748B]">
                                  ARCHIVED
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-[#5B6B7F] mt-0.5 tabular-nums">
                              {s.facilityCount} fac · {s.patientCount} beds · {s.criticalCount} crit ·{' '}
                              {s.redactionCount} PII redacted
                              {s.updatedAtIso ? ` · ${new Date(s.updatedAtIso).toLocaleDateString()}` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => void handleLoad(s.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] bg-white rounded hover:bg-[#F0F3F6] cursor-pointer"
                            >
                              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Load</span>
                            </button>
                            {s.status === 'active' && (
                              <button
                                type="button"
                                disabled={actionBusy !== null}
                                onClick={() => void handleArchive(s.id)}
                                title="Archive shift (locks edits)"
                                aria-label={`Archive ${s.shiftLabel}`}
                                className="p-1.5 text-[#475569] hover:text-[#B45309] border border-[#CBD5E1] bg-white rounded cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => void handleDelete(s.id)}
                              title="Delete shift"
                              aria-label={`Delete ${s.shiftLabel}`}
                              className="p-1.5 text-[#475569] hover:text-[#B91C1C] border border-[#CBD5E1] bg-white rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
