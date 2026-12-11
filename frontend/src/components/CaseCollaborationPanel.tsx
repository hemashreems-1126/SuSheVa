import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiClient } from '../api/client';
import { formatDateTime } from '../labels';

/** Modules M & O: Case Tasks, Collaborative Notes, and Unified Case Activity Feed. */
export const CaseCollaborationPanel: React.FC<{ caseId: string }> = ({ caseId }) => {
  const [tasks, setTasks] = useState<any[]>([]);
  const [comments, setComments] = useState<any[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteType, setNoteType] = useState('OBSERVATION');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([
        apiClient.getCaseTasks(caseId),
        apiClient.getCaseComments(caseId),
      ]);
      setTasks(t);
      setComments(c);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [caseId]);

  useEffect(() => {
    load();
  }, [load]);

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseTask(caseId, {
        title: taskTitle.trim(),
        assigned_to: taskAssignee.trim() || undefined,
      });
      setTaskTitle('');
      setTaskAssignee('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleTask = async (task: any) => {
    const next = task.status === 'COMPLETED' ? 'OPEN' : 'COMPLETED';
    try {
      await apiClient.updateCaseTask(task.id, { status: next });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseComment(caseId, {
        body: noteBody.trim(),
        comment_type: noteType,
      });
      setNoteBody('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="px-4 py-2.5 rounded-full border-2 border-black bg-black text-white font-mono text-xs">
          [ERROR] {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Follow-up Tasks */}
        <section className="brutal-card p-5 space-y-4">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider border-b-2 border-dashed border-black pb-2">
            Follow-up Tasks ({tasks.length})
          </h3>

          <form onSubmit={addTask} className="space-y-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New task (e.g. Request lien confirmation from Partner Bank)"
              className="w-full px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              required
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={taskAssignee}
                onChange={(e) => setTaskAssignee(e.target.value)}
                placeholder="Assign officer (optional)"
                className="flex-1 px-4 py-2 rounded-full border-2 border-black bg-white font-mono text-xs"
              />
              <button
                type="submit"
                disabled={busy || !taskTitle.trim()}
                className="px-4 py-2 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </form>

          {tasks.length === 0 ? (
            <p className="font-mono text-xs">No follow-up tasks assigned yet.</p>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li
                  key={t.id}
                  className="px-4 py-2.5 rounded-2xl border-2 border-black flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className={`font-bold ${t.status === 'COMPLETED' ? 'line-through opacity-60' : ''}`}>
                      {t.title}
                    </div>
                    <div className="font-mono text-[10px]">
                      ASSIGNED: {t.assigned_to || 'Unassigned'} · {t.status}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleTask(t)}
                    className={`px-3 py-1 rounded-full border-2 border-black font-mono text-[10px] font-bold uppercase shrink-0 ${
                      t.status === 'COMPLETED' ? 'bg-black text-white' : 'bg-white text-black hover:bg-black hover:text-white'
                    }`}
                  >
                    {t.status === 'COMPLETED' ? 'Done ✓' : 'Complete'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Internal Notes & Observations */}
        <section className="brutal-card p-5 space-y-4">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider border-b-2 border-dashed border-black pb-2">
            Investigator Notes &amp; Collaboration ({comments.length})
          </h3>

          <form onSubmit={addComment} className="space-y-2">
            <textarea
              rows={2}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Record observation, review comment, or bank coordination note…"
              className="w-full px-4 py-2 rounded-2xl border-2 border-black bg-white text-xs"
              required
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={noteType}
                onChange={(e) => setNoteType(e.target.value)}
                className="px-3.5 py-1.5 rounded-full border-2 border-black bg-white font-mono text-xs font-bold uppercase"
              >
                <option value="OBSERVATION">OBSERVATION</option>
                <option value="NOTE">NOTE</option>
                <option value="REVIEW">REVIEW</option>
                <option value="NOTIFICATION">NOTIFICATION</option>
              </select>
              <button
                type="submit"
                disabled={busy || !noteBody.trim()}
                className="px-4 py-1.5 bg-black text-white font-mono text-xs font-bold uppercase brutal-btn hover:bg-white hover:text-black"
              >
                Post Note
              </button>
            </div>
          </form>

          {comments.length === 0 ? (
            <p className="font-mono text-xs">No investigator notes recorded yet.</p>
          ) : (
            <ul className="space-y-2 max-h-72 overflow-y-auto">
              {comments.map((c) => (
                <li key={c.id} className="p-3.5 rounded-2xl border-2 border-black space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold">
                    <span>
                      [{c.comment_type}] {c.author}
                    </span>
                    <span>{formatDateTime(c.created_at)}</span>
                  </div>
                  <p className="leading-relaxed">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
