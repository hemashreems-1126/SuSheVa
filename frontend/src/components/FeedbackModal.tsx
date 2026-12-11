import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../api/client';
import { getAnalystAuditId } from '../auth/demoAuth';

interface FeedbackModalProps {
  caseId: string;
  /** The system's recommendation: FILE_STR or NO_FILE. */
  filingDecision?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

type Choice = 'REVERSE' | 'FACT_ERROR';

/** The analyst disagrees with the recommendation. Every choice is written to the hash-chained audit trail. */
export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  caseId,
  filingDecision,
  isOpen,
  onClose,
  onSubmitted,
}) => {
  const [choice, setChoice] = useState<Choice>('REVERSE');
  const [notes, setNotes] = useState('');
  const [name, setName] = useState(() => getAnalystAuditId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setChoice('REVERSE');
      setNotes('');
      setName(getAnalystAuditId());
      setError(null);
    }
  }, [isOpen, caseId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isStr = filingDecision === 'FILE_STR';
  const reverseLabel = isStr
    ? 'DO NOT FILE — OVERRIDE TO CLOSE WITH MEMO'
    : 'FILE STR — OVERRIDE TO ESCALATE FOR FILING';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNotes = notes.trim();
    const trimmedName = name.trim();
    if (!trimmedNotes || !trimmedName) return;

    setSubmitting(true);
    setError(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: choice === 'REVERSE' ? 'OVERRIDE' : 'DISAGREE',
        adjusted_decision: choice === 'REVERSE' ? (isStr ? 'NO_FILE' : 'FILE_STR') : undefined,
        notes: trimmedNotes,
        investigator_id: trimmedName,
      });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const option = (value: Choice, title: string, hint: string) => {
    const active = choice === value;
    return (
      <label
        className={`flex gap-3 px-4 py-3 rounded-2xl border-2 border-black cursor-pointer transition-colors ${
          active ? 'bg-black text-white shadow-brutal-sm' : 'bg-white text-black hover:bg-black hover:text-white'
        }`}
      >
        <input
          type="radio"
          name="choice"
          checked={active}
          onChange={() => setChoice(value)}
          className="mt-1 accent-black"
        />
        <span>
          <span className="block font-mono text-xs font-bold uppercase">{title}</span>
          <span className="block text-xs mt-0.5 opacity-90">{hint}</span>
        </span>
      </label>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border-[3px] border-black rounded-3xl max-w-lg w-full shadow-brutal-lg overflow-hidden">
        <div className="flex items-start justify-between px-6 py-4 border-b-2 border-black bg-black text-white">
          <div>
            <h3 id="feedback-modal-title" className="font-display text-base font-bold uppercase tracking-wide">
              Record Disagreement
            </h3>
            <p className="font-mono text-[11px] mt-0.5 opacity-90">
              Appended to SHA-256 audit chain for {caseId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full text-white border-2 border-white flex items-center justify-center hover:bg-white hover:text-black"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="px-4 py-2.5 rounded-2xl border-2 border-black bg-black text-white font-mono text-xs">
              [NOT SAVED] {error}
            </div>
          )}

          <div className="space-y-2.5">
            {option('REVERSE', reverseLabel, 'Updates the case outcome to your decision.')}
            {option(
              'FACT_ERROR',
              'A CITED FACT IS WRONG OR INCOMPLETE',
              'Keeps the decision open and logs what needs correction.',
            )}
          </div>

          <div>
            <label htmlFor="feedback-notes" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
              Rationale *
            </label>
            <textarea
              id="feedback-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified GST registration for this kirana merchant; UPI credits match daily counter sales."
              className="w-full px-4 py-2.5 rounded-2xl bg-white border-2 border-black text-sm text-black focus:outline-none focus:shadow-brutal-sm"
              required
            />
          </div>

          <div>
            <label htmlFor="feedback-analyst" className="block font-mono text-[11px] font-bold uppercase mb-1.5 pl-2">
              Susheva Bank Officer *
            </label>
            <input
              id="feedback-analyst"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-full bg-white border-2 border-black font-mono text-sm text-black focus:outline-none focus:shadow-brutal-sm"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t-2 border-dashed border-black">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white text-black font-mono text-xs font-bold uppercase brutal-btn hover:bg-black hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !notes.trim() || !name.trim()}
              className="px-5 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black disabled:opacity-40"
            >
              {submitting ? 'Saving…' : 'Record decision'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
