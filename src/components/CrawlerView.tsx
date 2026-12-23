import { useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
} from 'lucide-react';
import type { CrawlResult, Opportunity, UserRequirements } from '../types';
import { buildPlaywrightWorkflowScript, isSafeHttpUrl } from '../utils/matcher';
import { OpportunityRow } from './OpportunityRow';

interface CrawlerViewProps {
  requirements: UserRequirements;
  savedIds: Set<string>;
  onToggleSave: (opp: Opportunity) => void;
  onCrawlSuccess: (result: CrawlResult) => void;
}

function downloadTextFile(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CrawlerView({
  requirements,
  savedIds,
  onToggleSave,
  onCrawlSuccess,
}: CrawlerViewProps) {
  const [urlInput, setUrlInput] = useState(
    requirements.watchUrls[0] || 'https://www.ycombinator.com/internships'
  );
  const [mode, setMode] = useState<'crawl' | 'browser'>('crawl');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CrawlResult | null>(null);

  const runExtraction = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = urlInput.trim();
    if (!isSafeHttpUrl(target)) {
      setError('Enter a valid public URL starting with https:// or http://.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const endpoint = mode === 'browser' ? '/api/agent/automate' : '/api/agent/crawl';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target, requirements }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Extraction failed (${res.status}).`);
      }
      setResult(data as CrawlResult);
      onCrawlSuccess(data as CrawlResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract this career page.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Web Crawler & Browser Automation
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Scrape static career pages or render JavaScript-heavy job boards with headless Chromium to extract student roles and links directly into your feed.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadTextFile('beacon-crawler.ts', buildPlaywrightWorkflowScript(requirements))
          }
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export Playwright script
        </button>
      </div>

      <form
        onSubmit={runExtraction}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setMode('crawl')}
              aria-pressed={mode === 'crawl'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'crawl'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              HTML Scraper
            </button>
            <button
              type="button"
              onClick={() => setMode('browser')}
              aria-pressed={mode === 'browser'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'browser'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              Headless Browser
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {mode === 'crawl'
              ? 'Fast HTML + JSON-LD JobPosting parser for public career pages.'
              : 'Renders JS-driven ATS boards with headless Chromium before extracting links.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="crawler-url-input" className="sr-only">
            Target career page URL
          </label>
          <input
            id="crawler-url-input"
            type="url"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (error) setError('');
            }}
            placeholder="https://boards.greenhouse.io/company"
            className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {mode === 'browser' ? 'Rendering page' : 'Crawling page'}
              </>
            ) : mode === 'browser' ? (
              'Run browser extract'
            ) : (
              'Crawl URL'
            )}
          </button>
        </div>

        {requirements.watchUrls.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-xs">
            <span className="text-slate-500">Watched URLs:</span>
            {requirements.watchUrls.map((watchUrl, idx) => (
              <span key={watchUrl} className="inline-flex items-center gap-2">
                {idx > 0 && <span className="text-slate-300" aria-hidden="true">·</span>}
                <button
                  type="button"
                  onClick={() => setUrlInput(watchUrl)}
                  className="font-mono text-blue-700 hover:underline truncate max-w-xs"
                >
                  {watchUrl.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42)}
                </button>
              </span>
            ))}
          </div>
        )}
      </form>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900"
        >
          <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!result && !loading && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-slate-900">01. HTML Scraper & JSON-LD</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Fetches public career pages safely, checks structured schema.org JobPosting tags, and collects student role links for review.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-slate-900">02. Headless Chromium</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Executes client-side JavaScript on Greenhouse, Lever, or Ashby boards before capturing rendered titles and application links.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-slate-900">03. Automated Workflows</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Export a ready-to-run Playwright TypeScript script or pair it with a daily GitHub Actions cron schedule from Daily Reminders.
            </p>
          </div>
        </section>
      )}

      {result && (
        <div className="space-y-5">
          {/* Page metadata summary */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">
                  Engine: {result.engine === 'playwright' ? 'Headless Chromium' : 'HTML Scraper'}
                  {' · '}
                  <span className="font-mono tabular-nums">
                    {new Date(result.fetchedAt).toLocaleTimeString()}
                  </span>
                </p>
                <h2 className="font-display text-lg font-semibold text-slate-900 mt-0.5 truncate">
                  {result.pageTitle}
                </h2>
                {result.description && (
                  <p className="text-sm text-slate-600 mt-1 line-clamp-2">{result.description}</p>
                )}
              </div>
              <div className="grid grid-cols-3 gap-4 shrink-0 text-left sm:text-right">
                <div>
                  <p className="text-xs text-slate-500">Extracted roles</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {result.opportunities.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Links queued</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {result.discoveredLinks.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">JSON-LD jobs</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {result.jsonLdJobsCount}
                  </p>
                </div>
              </div>
            </div>

            {result.warnings && result.warnings.length > 0 && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-1">
                {result.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}
          </section>

          {/* Extracted opportunities */}
          <section className="space-y-2.5">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Parsed opportunities ({result.opportunities.length})
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {result.opportunities.length > 0 ? (
                result.opportunities.map((opp) => (
                  <OpportunityRow
                    key={opp.id}
                    opportunity={opp}
                    isSaved={savedIds.has(opp.id)}
                    onToggleSave={onToggleSave}
                  />
                ))
              ) : (
                <p className="px-5 py-6 text-sm text-slate-500">
                  No structured internship postings were parsed from this page. Check the discovered links below or try switching to Headless Browser mode for JavaScript-rendered boards.
                </p>
              )}
            </div>
          </section>

          {/* Discovered sub-links crawl queue */}
          {result.discoveredLinks.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Discovered career links ({result.discoveredLinks.length})
                </h3>
              </div>
              <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {result.discoveredLinks.map((link) => {
                  if (!isSafeHttpUrl(link.url)) return null;
                  return (
                    <li key={link.url} className="px-5 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">{link.text}</p>
                        <p className="text-xs font-mono text-slate-400 truncate">{link.url}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setUrlInput(link.url)}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                        >
                          Load URL
                        </button>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${link.text}`}
                          className="text-blue-700 hover:text-blue-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
