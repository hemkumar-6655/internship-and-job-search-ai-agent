import { useMemo, useState } from 'react';
import { CalendarPlus, ExternalLink, Trash2 } from 'lucide-react';
import type { SavedOpportunity, SavedStatus } from '../types';
import { buildDeadlineIcs, formatDeadlineLabel, isSafeHttpUrl } from '../utils/matcher';

interface SavedViewProps {
  saved: SavedOpportunity[];
  onUpdateSaved: (id: string, updates: { status: SavedStatus; notes: string; reminderDate: string }) => void;
  onRemoveSaved: (id: string) => void;
  onBrowseFeed: () => void;
}

const STATUS_TABS: Array<{ id: 'all' | SavedStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'interview', label: 'Interview' },
  { id: 'offer', label: 'Offer' },
  { id: 'archived', label: 'Archived' },
];

function downloadIcsFile(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SavedView({ saved, onUpdateSaved, onRemoveSaved, onBrowseFeed }: SavedViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SavedStatus>('all');
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});

  const visible = useMemo(
    () => (statusFilter === 'all' ? saved : saved.filter((item) => item.status === statusFilter)),
    [saved, statusFilter]
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: saved.length };
    for (const item of saved) {
      map[item.status] = (map[item.status] || 0) + 1;
    }
    return map;
  }, [saved]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Saved Tracker
        </h1>
        <p className="text-sm text-slate-600">
          Keep track of saved job notifications, application stages, notes, and deadline calendar reminders.
        </p>
      </div>

      <div
        className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full"
        role="tablist"
        aria-label="Filter saved opportunities by status"
      >
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}{' '}
              <span className="font-mono tabular-nums text-slate-400 ml-1">{counts[tab.id] || 0}</span>
            </button>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {visible.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {saved.length === 0 ? 'No saved notifications yet' : `No opportunities in "${statusFilter}"`}
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Save internships or job postings from the Discovery Feed or Web Crawler to track deadlines and application notes here.
            </p>
            <button
              type="button"
              onClick={onBrowseFeed}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              Browse discovery feed
            </button>
          </div>
        ) : (
          visible.map((item) => {
            const safeHref = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : '';
            const currentNotes = draftNotes[item.id] ?? item.notes;
            return (
              <article
                key={item.id}
                className="p-5 border-b border-slate-200 last:border-b-0 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{item.company}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.workMode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Due {formatDeadlineLabel(item.deadline)}
                      </span>
                    </div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      {item.title}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                      {item.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label htmlFor={`status-${item.id}`} className="sr-only">
                      Application status for {item.title}
                    </label>
                    <select
                      id={`status-${item.id}`}
                      value={item.status}
                      onChange={(e) =>
                        onUpdateSaved(item.id, {
                          status: e.target.value as SavedStatus,
                          notes: currentNotes,
                          reminderDate: item.reminderDate,
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="saved">Saved</option>
                      <option value="applied">Applied</option>
                      <option value="interview">Interview</option>
                      <option value="offer">Offer</option>
                      <option value="archived">Archived</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        downloadIcsFile(
                          `${item.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-deadline.ics`,
                          buildDeadlineIcs(item)
                        )
                      }
                      aria-label={`Download calendar reminder for ${item.title}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Reminder
                    </button>

                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${item.title} posting`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        Apply
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveSaved(item.id)}
                      aria-label={`Remove ${item.title} from saved tracker`}
                      className="p-1.5 text-slate-500 border border-slate-200 rounded-lg hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label htmlFor={`reminder-${item.id}`} className="block text-xs font-medium text-slate-500 mb-1">
                      Personal reminder date
                    </label>
                    <input
                      id={`reminder-${item.id}`}
                      type="date"
                      value={item.reminderDate || ''}
                      onChange={(e) =>
                        onUpdateSaved(item.id, {
                          status: item.status,
                          notes: currentNotes,
                          reminderDate: e.target.value,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor={`notes-${item.id}`} className="block text-xs font-medium text-slate-500 mb-1">
                      Application notes
                    </label>
                    <textarea
                      id={`notes-${item.id}`}
                      rows={2}
                      value={currentNotes}
                      onChange={(e) =>
                        setDraftNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      onBlur={() => {
                        if (currentNotes !== item.notes) {
                          onUpdateSaved(item.id, {
                            status: item.status,
                            notes: currentNotes,
                            reminderDate: item.reminderDate,
                          });
                        }
                      }}
                      placeholder="Referral contact, resume version, interview prep notes..."
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
