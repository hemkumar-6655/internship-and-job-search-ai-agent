import { useState } from 'react';
import { Bell, CalendarPlus, Check, Download } from 'lucide-react';
import type { DiscoveryChannel, UserRequirements, WorkflowRun } from '../types';
import {
  buildDailyReminderIcs,
  buildGitHubActionsCronYaml,
  getNextReminderLabel,
} from '../utils/matcher';

interface RemindersViewProps {
  requirements: UserRequirements;
  runs: WorkflowRun[];
  isRunningCheck: boolean;
  onSave: (next: UserRequirements) => void;
  onRunDailyCheck: () => void;
}

function downloadFile(filename: string, contents: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CHANNEL_OPTIONS: Array<{
  id: DiscoveryChannel;
  label: string;
  description: string;
}> = [
  {
    id: 'search',
    label: 'Web Search API',
    description: 'Live Google Search grounding for recently posted internships and student jobs.',
  },
  {
    id: 'crawl',
    label: 'HTML Scraper & Crawler',
    description: 'Fetches your watched career page URLs and parses schema.org JobPostings and links.',
  },
  {
    id: 'browser',
    label: 'Headless Browser Automation',
    description: 'Opens watched URLs in headless Chromium for JavaScript-rendered ATS boards.',
  },
];

export function RemindersView({
  requirements,
  runs,
  isRunningCheck,
  onSave,
  onRunDailyCheck,
}: RemindersViewProps) {
  const [notifStatus, setNotifStatus] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState(false);

  const nextCheck = getNextReminderLabel(requirements.reminderTime, requirements.lastCheckedAt);

  const toggleChannel = (id: DiscoveryChannel) => {
    const exists = requirements.activeChannels.includes(id);
    const next = exists
      ? requirements.activeChannels.filter((c) => c !== id)
      : [...requirements.activeChannels, id];
    if (next.length === 0) return;
    onSave({ ...requirements, activeChannels: next });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleEnableBrowserNotifs = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifStatus('Desktop notifications are not supported in this browser.');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        onSave({ ...requirements, browserNotifications: true });
        setNotifStatus('Browser notifications enabled for daily check reminders.');
        new Notification('Beacon Daily Reminders Enabled', {
          body: `You will be reminded when your ${requirements.reminderTime} check is ready.`,
        });
      } else {
        onSave({ ...requirements, browserNotifications: false });
        setNotifStatus('Permission declined. You can still use in-app reminders and the calendar export.');
      }
    } catch {
      setNotifStatus('Could not request notification permission in this frame.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Daily Reminders & Workflow
          </h1>
          <p className="text-sm text-slate-600">
            Configure when the agent checks for new opportunities, which discovery tools run, and export recurring calendar or cron workflows.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadFile(
              'beacon-daily-reminder.ics',
              buildDailyReminderIcs(requirements),
              'text/calendar;charset=utf-8'
            )
          }
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Download calendar reminder
        </button>
      </div>

      {/* Schedule settings */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Daily Check Schedule</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Next scheduled check: <span className="font-mono text-slate-800">{nextCheck}</span>
              {requirements.lastCheckedAt
                ? ` · Last run ${new Date(requirements.lastCheckedAt).toLocaleString()}`
                : ' · Not run yet'}
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Updated
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label htmlFor="reminder-enabled" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Daily reminders
            </label>
            <button
              id="reminder-enabled"
              type="button"
              aria-pressed={requirements.reminderEnabled}
              onClick={() => {
                onSave({ ...requirements, reminderEnabled: !requirements.reminderEnabled });
                setSavedNotice(true);
                setTimeout(() => setSavedNotice(false), 1800);
              }}
              className={`w-full h-9 px-3.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap text-left ${
                requirements.reminderEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {requirements.reminderEnabled ? 'Enabled' : 'Paused'}
            </button>
          </div>

          <div>
            <label htmlFor="reminder-time" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Daily check time
            </label>
            <input
              id="reminder-time"
              type="time"
              value={requirements.reminderTime}
              onChange={(e) => {
                if (/^([01]\d|2[0-3]):[0-5]\d$/.test(e.target.value)) {
                  onSave({ ...requirements, reminderTime: e.target.value });
                  setSavedNotice(true);
                  setTimeout(() => setSavedNotice(false), 1800);
                }
              }}
              className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-1.5">Timezone</p>
            <p className="h-9 px-3 flex items-center text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 truncate">
              {requirements.reminderTimezone || 'UTC'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleEnableBrowserNotifs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            {requirements.browserNotifications ? 'Browser alerts active' : 'Enable browser alerts'}
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                'beacon-daily-reminder.ics',
                buildDailyReminderIcs(requirements),
                'text/calendar;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add daily calendar reminder (.ics)
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                'beacon-daily.yml',
                buildGitHubActionsCronYaml(requirements),
                'text/yaml;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export GitHub Actions cron (.yml)
          </button>
        </div>
        {notifStatus && <p className="text-xs text-slate-600">{notifStatus}</p>}
      </section>

      {/* Active discovery channels */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Active Discovery Channels</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select which automation stages run during each daily check. At least one channel remains active.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {CHANNEL_OPTIONS.map((ch) => {
            const active = requirements.activeChannels.includes(ch.id);
            return (
              <div key={ch.id} className="px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">{ch.label}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{ch.description}</p>
                </div>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleChannel(ch.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {active ? 'Included' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Workflow run history */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Workflow Run History</h2>
        </div>

        {runs.length === 0 ? (
          <p className="px-6 py-8 text-sm text-slate-500 text-center">
            No workflow runs recorded yet. Click <span className="font-medium text-slate-700">Run daily check</span> in the top bar to execute your first automated discovery cycle.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Timestamp</th>
                  <th className="px-5 py-3 font-semibold">Trigger</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold text-right">Found</th>
                  <th className="px-5 py-3 font-semibold text-right">Matched</th>
                  <th className="px-5 py-3 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runs.map((run) => (
                  <tr key={run.runId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {run.completedAt ? new Date(run.completedAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-5 py-3 capitalize text-slate-800 whitespace-nowrap">
                      {run.trigger}
                    </td>
                    <td className="px-5 py-3 capitalize whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          run.status === 'completed'
                            ? 'text-emerald-700'
                            : run.status === 'partial'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-right text-slate-800">
                      {run.totalFound}
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-right text-slate-800">
                      {run.newMatched}
                    </td>
                    <td className="px-5 py-3 text-slate-600 max-w-xs truncate">
                      {run.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
