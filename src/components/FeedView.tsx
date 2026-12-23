import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Search,
  XCircle,
} from 'lucide-react';
import type {
  GroundingSource,
  Opportunity,
  OpportunityType,
  PipelineStepState,
  UserRequirements,
} from '../types';
import { getNextReminderLabel, isSafeHttpUrl } from '../utils/matcher';
import { OpportunityRow } from './OpportunityRow';

interface FeedViewProps {
  opportunities: Opportunity[];
  savedIds: Set<string>;
  requirements: UserRequirements;
  isDue: boolean;
  isRunningCheck: boolean;
  isSearching: boolean;
  pipelineSteps: PipelineStepState[];
  sources: GroundingSource[];
  errorMessage: string;
  searchNotice?: string;
  onDismissNotice?: () => void;
  onDismissError: () => void;
  onRunDailyCheck: () => void;
  onLiveSearch: (query: string) => void;
  onToggleSave: (opp: Opportunity) => void;
  onGoToRequirements: () => void;
}

const FILTER_TABS: Array<{ id: 'all' | OpportunityType; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'internship', label: 'Internships' },
  { id: 'new-grad', label: 'New grad' },
  { id: 'co-op', label: 'Co-op' },
  { id: 'fellowship', label: 'Fellowships' },
  { id: 'part-time', label: 'Part-time' },
];

export function FeedView({
  opportunities,
  savedIds,
  requirements,
  isDue,
  isRunningCheck,
  isSearching,
  pipelineSteps,
  sources,
  errorMessage,
  searchNotice,
  onDismissNotice,
  onDismissError,
  onRunDailyCheck,
  onLiveSearch,
  onToggleSave,
  onGoToRequirements,
}: FeedViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [localFilter, setLocalFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | OpportunityType>('all');
  const [sortBy, setSortBy] = useState<'match' | 'deadline' | 'newest'>('match');
  const [bannerError, setBannerError] = useState(false);

  const highMatchCount = useMemo(
    () => opportunities.filter((o) => o.matchScore >= 75).length,
    [opportunities]
  );
  const newTodayCount = useMemo(
    () => opportunities.filter((o) => o.isNew).length,
    [opportunities]
  );
  const nextCheckLabel = getNextReminderLabel(requirements.reminderTime, requirements.lastCheckedAt);

  const filtered = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    return opportunities
      .filter((opp) => {
        if (typeFilter !== 'all' && opp.type !== typeFilter) return false;
        if (!q) return true;
        return (
          opp.title.toLowerCase().includes(q) ||
          opp.company.toLowerCase().includes(q) ||
          opp.location.toLowerCase().includes(q) ||
          opp.skills.some((s) => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'match') return b.matchScore - a.matchScore;
        if (sortBy === 'newest') return (b.discoveredAt || '').localeCompare(a.discoveredAt || '');
        const da = a.deadline && a.deadline.toLowerCase() !== 'rolling' ? new Date(a.deadline).getTime() : Number.MAX_SAFE_INTEGER;
        const db = b.deadline && b.deadline.toLowerCase() !== 'rolling' ? new Date(b.deadline).getTime() : Number.MAX_SAFE_INTEGER;
        return (Number.isNaN(da) ? Number.MAX_SAFE_INTEGER : da) - (Number.isNaN(db) ? Number.MAX_SAFE_INTEGER : db);
      });
  }, [opportunities, typeFilter, localFilter, sortBy]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLiveSearch(searchQuery.trim());
  };

  const hasSampleOnly = opportunities.length > 0 && opportunities.every((o) => o.sourceMethod === 'sample');

  return (
    <div className="space-y-6">
      {/* Daily briefing banner with generated architectural desk photograph */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
        {!bannerError ? (
          <img
            src="/src/assets/images/briefing_desk_banner_1798006292828.jpg"
            alt="Quiet university study desk prepared for morning career search"
            referrerPolicy="no-referrer"
            onError={() => setBannerError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        ) : null}
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/80 to-slate-900/45"
          aria-hidden="true"
        />

        <div className="relative px-6 py-7 sm:px-8 sm:py-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-xl space-y-2">
            <p className="text-xs font-medium text-slate-300">
              {requirements.major || 'Student career agent'}
              {requirements.graduationYear ? ` · Class of ${requirements.graduationYear}` : ''}
              {isDue ? ' · Daily check due' : ` · Next check ${nextCheckLabel}`}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Daily job & internship updates, matched to your criteria.
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed max-w-lg">
              Searches live career boards, crawls your saved URLs, and highlights openings that fit your skills before deadlines close.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onRunDailyCheck}
              disabled={isRunningCheck || isSearching}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {isRunningCheck ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Running daily check
                </>
              ) : (
                'Run daily check'
              )}
            </button>
            <button
              type="button"
              onClick={onGoToRequirements}
              className="px-4 py-2.5 text-sm font-medium text-white border border-white/30 bg-white/10 rounded-lg hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Edit requirements
            </button>
          </div>
        </div>

        {/* Clean 4-column summary strip separated by subtle hairlines */}
        <div className="relative grid grid-cols-2 lg:grid-cols-4 border-t border-white/15 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="px-6 py-3.5 border-r border-white/10">
            <p className="text-xs text-slate-300">Active listings</p>
            <p className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">{opportunities.length}</p>
          </div>
          <div className="px-6 py-3.5 lg:border-r border-white/10">
            <p className="text-xs text-slate-300">Strong matches (75%+)</p>
            <p className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">{highMatchCount}</p>
          </div>
          <div className="px-6 py-3.5 border-t lg:border-t-0 border-r border-white/10">
            <p className="text-xs text-slate-300">Saved to tracker</p>
            <p className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">{savedIds.size}</p>
          </div>
          <div className="px-6 py-3.5 border-t lg:border-t-0">
            <p className="text-xs text-slate-300">New updates</p>
            <p className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">{newTodayCount}</p>
          </div>
        </div>
      </section>

      {/* Daily check due notice */}
      {isDue && !isRunningCheck && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl"
        >
          <div className="flex items-start gap-2.5 text-sm text-amber-950">
            <Clock className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              Your daily opportunity check ({requirements.reminderTime}) is due. Run it now to pull fresh postings across your active channels.
            </span>
          </div>
          <button
            type="button"
            onClick={onRunDailyCheck}
            className="px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Check now
          </button>
        </div>
      )}

      {/* Error alert */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">{errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="text-xs font-medium text-red-800 hover:underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search provider notice (e.g. switched to live public job-board APIs on 429 quota) */}
      {searchNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 px-4 py-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-950"
        >
          <p className="leading-relaxed">{searchNotice}</p>
          {onDismissNotice && (
            <button
              type="button"
              onClick={onDismissNotice}
              className="font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Live Web Search Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-2"
      >
        <div className="relative flex-1">
          <Search
            className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="live-web-search" className="sr-only">
            Search the live web for student jobs and internships
          </label>
          <input
            id="live-web-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Run live web search (e.g. Summer 2027 AI engineering internships remote)..."
            className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={isSearching || isRunningCheck}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {isSearching ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Searching web
            </>
          ) : (
            'Search live web'
          )}
        </button>
      </form>

      {/* Multi-step workflow progress */}
      {pipelineSteps.length > 0 && (
        <section
          aria-label="Workflow execution progress"
          className="bg-white border border-slate-200 rounded-xl px-5 py-4"
        >
          <h2 className="text-xs font-semibold text-slate-500 mb-3">Workflow progress</h2>
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {pipelineSteps.map((step) => (
              <li key={step.id} className="flex items-start gap-2 min-w-0">
                {step.status === 'running' && (
                  <Loader2 className="h-4 w-4 text-blue-600 animate-spin shrink-0 mt-0.5" aria-hidden="true" />
                )}
                {step.status === 'done' && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                {step.status === 'error' && (
                  <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                {(step.status === 'idle' || step.status === 'skipped') && (
                  <Clock className="h-4 w-4 text-slate-300 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className={`text-xs font-medium truncate ${step.status === 'skipped' ? 'text-slate-400' : 'text-slate-900'}`}>
                    {step.label}
                  </p>
                  {step.detail && (
                    <p className="text-xs text-slate-500 truncate">{step.detail}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Filter & sort toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          role="tablist"
          aria-label="Filter opportunities by type"
        >
          {FILTER_TABS.map((tab) => {
            const active = typeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="feed-filter-input" className="sr-only">
            Filter displayed opportunities
          </label>
          <input
            id="feed-filter-input"
            type="text"
            value={localFilter}
            onChange={(e) => setLocalFilter(e.target.value)}
            placeholder="Filter by role, company, or skill"
            className="flex-1 sm:w-56 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <label htmlFor="feed-sort" className="sr-only">
            Sort opportunities
          </label>
          <select
            id="feed-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'match' | 'deadline' | 'newest')}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="match">Sort: Best match</option>
            <option value="deadline">Sort: Soonest deadline</option>
            <option value="newest">Sort: Most recent</option>
          </select>
        </div>
      </div>

      {/* Honest label when displaying sample starter data */}
      {hasSampleOnly && (
        <p className="text-xs text-slate-500">
          Showing starter sample listings matched to your profile. Use <span className="font-medium text-slate-700">Search live web</span> or <span className="font-medium text-slate-700">Run daily check</span> above to fetch live postings from Google Search and your watched career pages.
        </p>
      )}

      {/* Opportunity list container (single elevation) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length > 0 ? (
          filtered.map((opp) => (
            <OpportunityRow
              key={opp.id}
              opportunity={opp}
              isSaved={savedIds.has(opp.id)}
              onToggleSave={onToggleSave}
            />
          ))
        ) : (
          <div className="px-6 py-12 text-center space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900">
              No matching opportunities found
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Try clearing your filter criteria or run a live web search to discover new internships and student roles.
            </p>
            <div className="pt-1 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setLocalFilter('');
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Reset filters
              </button>
              <button
                type="button"
                onClick={() => onLiveSearch('')}
                className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                Search live web
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Grounded search source citations */}
      {sources.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl px-5 py-4 space-y-2.5">
          <h2 className="text-xs font-semibold text-slate-500">
            Web search sources consulted ({sources.length})
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
            {sources.slice(0, 12).map((src) => {
              if (!isSafeHttpUrl(src.url)) return null;
              return (
                <li key={src.url} className="min-w-0">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-blue-700 hover:underline max-w-full"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{src.title || src.url}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
