import { useState } from 'react';
import { Bookmark, BookmarkCheck, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import type { Opportunity } from '../types';
import { daysUntilDeadline, formatDeadlineLabel, isSafeHttpUrl } from '../utils/matcher';

interface OpportunityRowProps {
  opportunity: Opportunity;
  isSaved: boolean;
  onToggleSave: (opp: Opportunity) => void;
}

const TYPE_LABEL: Record<Opportunity['type'], string> = {
  internship: 'Internship',
  'new-grad': 'New grad',
  'co-op': 'Co-op',
  fellowship: 'Fellowship',
  'part-time': 'Part-time',
};

const METHOD_LABEL: Record<Opportunity['sourceMethod'], string> = {
  search: 'Web search',
  crawl: 'HTML crawler',
  browser: 'Headless browser',
  sample: 'Sample listing',
};

export function OpportunityRow({ opportunity, isSaved, onToggleSave }: OpportunityRowProps) {
  const [expanded, setExpanded] = useState(false);
  const daysLeft = daysUntilDeadline(opportunity.deadline);
  const deadlineLabel = formatDeadlineLabel(opportunity.deadline);
  const safeHref = isSafeHttpUrl(opportunity.sourceUrl) ? opportunity.sourceUrl : '';

  const matchColor =
    opportunity.matchScore >= 80
      ? 'text-emerald-700'
      : opportunity.matchScore >= 55
        ? 'text-amber-700'
        : 'text-slate-500';

  const urgencyLabel =
    daysLeft !== null && daysLeft >= 0 && daysLeft <= 10
      ? `${daysLeft}d left`
      : null;

  return (
    <article className="border-b border-slate-200 last:border-b-0 transition-colors hover:bg-slate-50/70">
      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          {/* Unboxed quiet metadata line (Zero-Pill discipline) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="font-medium text-slate-700">{opportunity.company}</span>
            <span aria-hidden="true">·</span>
            <span>{TYPE_LABEL[opportunity.type]}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{opportunity.workMode}</span>
            <span aria-hidden="true">·</span>
            <span>{METHOD_LABEL[opportunity.sourceMethod]}</span>
            {opportunity.isNew && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-blue-700">New today</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            <h3 className="font-display text-base font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
              {opportunity.title}
            </h3>
          </button>

          <p className="text-sm text-slate-600 leading-relaxed line-clamp-2 max-w-3xl">
            {opportunity.summary || 'Open the source link to view the full job description and application requirements.'}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-500">
            <span>{opportunity.location || 'Location unspecified'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-700">
              {opportunity.stipend || 'Pay not listed'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={urgencyLabel ? 'font-mono tabular-nums text-amber-700 font-medium' : 'font-mono tabular-nums'}>
              Due {deadlineLabel}
              {urgencyLabel ? ` (${urgencyLabel})` : ''}
            </span>
          </div>
        </div>

        <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-2.5 shrink-0">
          <div className="text-left sm:text-right">
            <span className={`font-mono text-sm font-semibold tabular-nums ${matchColor}`}>
              {opportunity.matchScore}% match
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleSave(opportunity)}
              aria-label={
                isSaved
                  ? `Remove ${opportunity.title} from saved opportunities`
                  : `Save ${opportunity.title} at ${opportunity.company}`
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isSaved
                  ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {isSaved ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Saved
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  Save
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? `Collapse details for ${opportunity.title}` : `Expand details for ${opportunity.title}`}
              aria-expanded={expanded}
              className="p-1.5 text-slate-500 border border-slate-200 rounded-lg hover:bg-slate-100 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="px-5 pb-4 pt-1 border-t border-slate-100 bg-slate-50/60">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-3 text-sm">
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Eligibility</p>
              <p className="text-slate-700 leading-relaxed">
                {opportunity.eligibility || 'Check source posting for degree and graduation year criteria.'}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Skills listed</p>
              <p className="text-slate-700 leading-relaxed">
                {opportunity.skills.length > 0 ? opportunity.skills.join(' · ') : 'Not specified'}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1">Why it matched</p>
              {opportunity.matchReasons.length > 0 ? (
                <ul className="space-y-1 text-slate-700 text-xs">
                  {opportunity.matchReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Update your requirements profile to sharpen match ranking.</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
            <span className="text-xs text-slate-500">
              Source: {opportunity.sourceName || 'Career board'}
            </span>
            {safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0"
              >
                Open original posting
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : (
              <span className="text-xs text-slate-400">No external URL listed</span>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
