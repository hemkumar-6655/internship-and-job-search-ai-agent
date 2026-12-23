import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Menu, RefreshCw } from 'lucide-react';
import {
  DEFAULT_REQUIREMENTS,
  INITIAL_RUN_HISTORY,
  SAMPLE_OPPORTUNITIES,
} from './data/seed';
import {
  auth,
  signInWithGooglePopup,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import {
  loadUserDataFromFirestore,
  logWorkflowRun,
  persistDiscoveredOpportunities,
  removeSavedOpportunity,
  savePreferencesToFirestore,
  updateSavedOpportunityMeta,
  upsertSavedOpportunity,
} from './lib/store';
import type {
  AppSection,
  ChatMessage,
  CrawlResult,
  GroundingSource,
  Opportunity,
  PipelineStepState,
  SavedOpportunity,
  SavedStatus,
  UserRequirements,
  WorkflowRun,
} from './types';
import {
  deduplicateOpportunities,
  isDailyCheckDue,
  scoreOpportunities,
} from './utils/matcher';
import { ChatView } from './components/ChatView';
import { CrawlerView } from './components/CrawlerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedView } from './components/FeedView';
import { RemindersView } from './components/RemindersView';
import { RequirementsView } from './components/RequirementsView';
import { SavedView } from './components/SavedView';
import { Sidebar } from './components/Sidebar';

const LOCAL_KEYS = {
  req: 'beacon_requirements_v1',
  opps: 'beacon_opportunities_v1',
  saved: 'beacon_saved_v1',
  runs: 'beacon_runs_v1',
  chat: 'beacon_chat_v1',
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues
  }
}

const SECTION_TITLE: Record<AppSection, string> = {
  feed: 'Discovery Feed',
  saved: 'Saved Tracker',
  chat: 'Career Chat',
  requirements: 'Requirements',
  crawler: 'Web Crawler',
  reminders: 'Daily Reminders',
};

function BeaconWorkspace() {
  const [section, setSection] = useState<AppSection>('feed');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [requirements, setRequirements] = useState<UserRequirements>(() =>
    readLocal(LOCAL_KEYS.req, DEFAULT_REQUIREMENTS)
  );
  const [opportunities, setOpportunities] = useState<Opportunity[]>(() =>
    scoreOpportunities(
      readLocal(LOCAL_KEYS.opps, SAMPLE_OPPORTUNITIES),
      readLocal(LOCAL_KEYS.req, DEFAULT_REQUIREMENTS)
    )
  );
  const [saved, setSaved] = useState<SavedOpportunity[]>(() =>
    readLocal(LOCAL_KEYS.saved, [])
  );
  const [runs, setRuns] = useState<WorkflowRun[]>(() =>
    readLocal(LOCAL_KEYS.runs, INITIAL_RUN_HISTORY)
  );
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    readLocal(LOCAL_KEYS.chat, [])
  );

  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isRunningCheck, setIsRunningCheck] = useState(false);
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStepState[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [searchNotice, setSearchNotice] = useState('');

  // Startup Firestore connectivity probe
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Auth readiness gate and cloud sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        try {
          const data = await loadUserDataFromFirestore(nextUser.uid);
          const nextReq = data.preferences ?? requirements;
          if (data.preferences) {
            setRequirements(data.preferences);
          } else {
            await savePreferencesToFirestore(nextUser.uid, nextReq);
          }
          if (data.saved.length > 0) {
            setSaved(data.saved);
          }
          if (data.discovered.length > 0) {
            setOpportunities(scoreOpportunities(data.discovered, nextReq));
          }
          if (data.runs.length > 0) {
            setRuns(data.runs);
          }
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? `Cloud sync issue: ${err.message}` : 'Unable to load cloud data.'
          );
        }
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist locally so first-time / signed-out users retain full state across reloads
  useEffect(() => {
    writeLocal(LOCAL_KEYS.req, requirements);
  }, [requirements]);

  useEffect(() => {
    writeLocal(LOCAL_KEYS.opps, opportunities);
  }, [opportunities]);

  useEffect(() => {
    writeLocal(LOCAL_KEYS.saved, saved);
  }, [saved]);

  useEffect(() => {
    writeLocal(LOCAL_KEYS.runs, runs);
  }, [runs]);

  useEffect(() => {
    writeLocal(LOCAL_KEYS.chat, chatMessages.slice(-40));
  }, [chatMessages]);

  const savedIds = useMemo(() => new Set(saved.map((item) => item.id)), [saved]);
  const newCount = useMemo(
    () => opportunities.filter((item) => item.isNew).length,
    [opportunities]
  );
  const isDue = useMemo(
    () =>
      isDailyCheckDue(
        requirements.lastCheckedAt,
        requirements.reminderTime,
        requirements.reminderEnabled
      ),
    [requirements.lastCheckedAt, requirements.reminderTime, requirements.reminderEnabled]
  );

  const handleSignIn = async () => {
    setErrorMessage('');
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  const handleSaveRequirements = useCallback(
    async (next: UserRequirements) => {
      setRequirements(next);
      setOpportunities((prev) => scoreOpportunities(prev, next));
      if (user) {
        try {
          await savePreferencesToFirestore(user.uid, next);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Could not sync requirements.');
        }
      }
    },
    [user]
  );

  const handleToggleSave = useCallback(
    async (opp: Opportunity) => {
      const exists = savedIds.has(opp.id);
      if (exists) {
        setSaved((prev) => prev.filter((item) => item.id !== opp.id));
        if (user) {
          try {
            await removeSavedOpportunity(user.uid, opp.id);
          } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not remove saved item.');
          }
        }
      } else {
        const entry: SavedOpportunity = {
          ...opp,
          status: 'saved',
          notes: '',
          reminderDate: opp.deadline && /^\d{4}-\d{2}-\d{2}/.test(opp.deadline) ? opp.deadline.slice(0, 10) : '',
        };
        setSaved((prev) => [entry, ...prev]);
        if (user) {
          try {
            await upsertSavedOpportunity(user.uid, entry);
          } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save opportunity.');
          }
        }
      }
    },
    [savedIds, user]
  );

  const handleUpdateSaved = useCallback(
    async (id: string, updates: { status: SavedStatus; notes: string; reminderDate: string }) => {
      setSaved((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
      );
      if (user) {
        try {
          await updateSavedOpportunityMeta(user.uid, id, updates);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Could not update saved item.');
        }
      }
    },
    [user]
  );

  const handleRemoveSaved = useCallback(
    async (id: string) => {
      setSaved((prev) => prev.filter((item) => item.id !== id));
      if (user) {
        try {
          await removeSavedOpportunity(user.uid, id);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Could not remove saved item.');
        }
      }
    },
    [user]
  );

  const handleLiveSearch = useCallback(
    async (query: string) => {
      setIsSearching(true);
      setErrorMessage('');
      setSearchNotice('');
      setSection('feed');
      try {
        const res = await fetch('/api/agent/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requirements, query }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Web search failed (${res.status}).`);
        }

        const fresh: Opportunity[] = Array.isArray(data.opportunities) ? data.opportunities : [];
        const newSources: GroundingSource[] = Array.isArray(data.sources) ? data.sources : [];
        setSources(newSources);
        if (typeof data.notice === 'string' && data.notice.trim()) {
          setSearchNotice(data.notice);
        }

        setOpportunities((prev) => {
          const withoutSampleIfFresh =
            fresh.length > 0 ? prev.filter((item) => item.sourceMethod !== 'sample') : prev;
          const merged = deduplicateOpportunities([...fresh, ...withoutSampleIfFresh]);
          return scoreOpportunities(merged, requirements);
        });

        const nowIso = new Date().toISOString();
        const run: WorkflowRun = {
          runId: `run-${Date.now().toString(36)}`,
          trigger: 'manual',
          status: 'completed',
          channelsUsed: ['search'],
          queriesRun: 1,
          urlsCrawled: 0,
          totalFound: fresh.length,
          newMatched: fresh.filter((o) => o.matchScore >= 60).length,
          summary: data.summary || `Live search returned ${fresh.length} opportunities.`,
          startedAt: nowIso,
          completedAt: nowIso,
        };
        setRuns((prev) => [run, ...prev.slice(0, 29)]);

        if (user && fresh.length > 0) {
          await persistDiscoveredOpportunities(user.uid, fresh);
          await logWorkflowRun(user.uid, run);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to complete live web search.'
        );
      } finally {
        setIsSearching(false);
      }
    },
    [requirements, user]
  );

  const handleCrawlSuccess = useCallback(
    async (result: CrawlResult) => {
      if (result.opportunities.length > 0) {
        setOpportunities((prev) => {
          const merged = deduplicateOpportunities([
            ...result.opportunities,
            ...prev.filter((item) => item.sourceMethod !== 'sample'),
          ]);
          return scoreOpportunities(merged, requirements);
        });
      }
      const nowIso = new Date().toISOString();
      const run: WorkflowRun = {
        runId: `run-${Date.now().toString(36)}`,
        trigger: result.engine === 'playwright' ? 'browser' : 'crawl',
        status: 'completed',
        channelsUsed: [result.engine === 'playwright' ? 'browser' : 'crawl'],
        queriesRun: 0,
        urlsCrawled: 1,
        totalFound: result.opportunities.length,
        newMatched: result.opportunities.filter((o) => o.matchScore >= 60).length,
        summary: `Extracted ${result.opportunities.length} roles and ${result.discoveredLinks.length} links from ${result.pageTitle}.`,
        startedAt: nowIso,
        completedAt: nowIso,
      };
      setRuns((prev) => [run, ...prev.slice(0, 29)]);

      if (user) {
        if (result.opportunities.length > 0) {
          await persistDiscoveredOpportunities(user.uid, result.opportunities);
        }
        await logWorkflowRun(user.uid, run);
      }
    },
    [requirements, user]
  );

  const handleRunDailyCheck = useCallback(async () => {
    setIsRunningCheck(true);
    setErrorMessage('');
    setSection('feed');
    const startedAt = new Date().toISOString();

    const useSearch = requirements.activeChannels.includes('search');
    const useCrawl = requirements.activeChannels.includes('crawl');
    const useBrowser = requirements.activeChannels.includes('browser');
    const watchTargets = requirements.watchUrls.slice(0, 2);

    const initialSteps: PipelineStepState[] = [
      { id: 'search', label: 'Web Search', status: useSearch ? 'idle' : 'skipped', detail: useSearch ? 'Pending' : 'Off' },
      { id: 'crawl', label: 'HTML Crawler', status: useCrawl && watchTargets.length ? 'idle' : 'skipped', detail: useCrawl ? (watchTargets.length ? `${watchTargets.length} URL(s)` : 'No URLs') : 'Off' },
      { id: 'browser', label: 'Headless Browser', status: useBrowser && watchTargets.length ? 'idle' : 'skipped', detail: useBrowser ? (watchTargets.length ? '1 target URL' : 'No URLs') : 'Off' },
      { id: 'match', label: 'Match & Rank', status: 'idle', detail: 'Pending' },
      { id: 'persist', label: 'Save Digest', status: 'idle', detail: 'Pending' },
    ];
    setPipelineSteps(initialSteps);

    const patchStep = (id: PipelineStepState['id'], patch: Partial<PipelineStepState>) => {
      setPipelineSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    };

    const collected: Opportunity[] = [];
    const errors: string[] = [];
    let queriesRun = 0;
    let urlsCrawled = 0;

    // 1. Live Web Search
    if (useSearch) {
      patchStep('search', { status: 'running', detail: 'Searching web...' });
      try {
        const res = await fetch('/api/agent/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requirements }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Search error');
        const found: Opportunity[] = Array.isArray(data.opportunities) ? data.opportunities : [];
        collected.push(...found);
        queriesRun += 1;
        if (Array.isArray(data.sources)) setSources(data.sources);
        if (typeof data.notice === 'string' && data.notice.trim()) {
          setSearchNotice(data.notice);
        }
        patchStep('search', { status: 'done', detail: `${found.length} found` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Search failed';
        errors.push(`Web search: ${msg}`);
        patchStep('search', { status: 'error', detail: 'Failed' });
      }
    }

    // 2. HTML Scraper / Crawler
    if (useCrawl && watchTargets.length > 0) {
      patchStep('crawl', { status: 'running', detail: 'Crawling boards...' });
      let crawlCount = 0;
      for (const targetUrl of watchTargets) {
        try {
          const res = await fetch('/api/agent/crawl', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: targetUrl, requirements }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || 'Crawl failed');
          const found: Opportunity[] = Array.isArray(data.opportunities) ? data.opportunities : [];
          collected.push(...found);
          crawlCount += found.length;
          urlsCrawled += 1;
        } catch (err) {
          errors.push(`Crawl (${targetUrl}): ${err instanceof Error ? err.message : 'failed'}`);
        }
      }
      patchStep('crawl', {
        status: urlsCrawled > 0 ? 'done' : 'error',
        detail: `${crawlCount} found`,
      });
    }

    // 3. Headless Browser Automation
    if (useBrowser && watchTargets.length > 0) {
      patchStep('browser', { status: 'running', detail: 'Rendering page...' });
      try {
        const res = await fetch('/api/agent/automate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: watchTargets[0], requirements }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Browser extract failed');
        const found: Opportunity[] = Array.isArray(data.opportunities) ? data.opportunities : [];
        collected.push(...found);
        urlsCrawled += 1;
        patchStep('browser', { status: 'done', detail: `${found.length} found` });
      } catch (err) {
        errors.push(`Browser: ${err instanceof Error ? err.message : 'failed'}`);
        patchStep('browser', { status: 'error', detail: 'Failed' });
      }
    }

    // 4. Match & Deduplicate
    patchStep('match', { status: 'running', detail: 'Scoring...' });
    let mergedList: Opportunity[] = [];
    setOpportunities((prev) => {
      const base = collected.length > 0 ? prev.filter((item) => item.sourceMethod !== 'sample') : prev;
      mergedList = scoreOpportunities(deduplicateOpportunities([...collected, ...base]), requirements);
      return mergedList;
    });
    const matchedCount = collected.filter((o) => o.matchScore >= 60).length;
    patchStep('match', { status: 'done', detail: `${matchedCount} strong` });

    // 5. Persist Digest & Run History
    patchStep('persist', { status: 'running', detail: 'Saving...' });
    const completedAt = new Date().toISOString();
    const updatedReq: UserRequirements = { ...requirements, lastCheckedAt: completedAt };
    setRequirements(updatedReq);

    const status: WorkflowRun['status'] =
      errors.length === 0 ? 'completed' : collected.length > 0 ? 'partial' : 'failed';
    const run: WorkflowRun = {
      runId: `run-${Date.now().toString(36)}`,
      trigger: 'daily',
      status,
      channelsUsed: requirements.activeChannels,
      queriesRun,
      urlsCrawled,
      totalFound: collected.length,
      newMatched: matchedCount,
      summary:
        errors.length === 0
          ? `Daily check finished: ${collected.length} opportunities found (${matchedCount} strong matches).`
          : `Finished with warnings: ${errors[0]}`,
      startedAt,
      completedAt,
    };
    setRuns((prev) => [run, ...prev.slice(0, 29)]);

    if (user) {
      try {
        await savePreferencesToFirestore(user.uid, updatedReq);
        if (collected.length > 0) {
          await persistDiscoveredOpportunities(user.uid, collected);
        }
        await logWorkflowRun(user.uid, run);
      } catch (err) {
        errors.push(`Cloud sync: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }

    if (errors.length > 0) {
      setErrorMessage(errors[0]);
    }
    patchStep('persist', { status: 'done', detail: 'Recorded' });

    if (
      requirements.browserNotifications &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted' &&
      collected.length > 0
    ) {
      new Notification('Beacon Daily Check Complete', {
        body: `Found ${collected.length} student opportunities (${matchedCount} strong matches).`,
      });
    }

    setIsRunningCheck(false);
  }, [requirements, user]);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        activeSection={section}
        onSelect={setSection}
        savedCount={saved.length}
        newCount={newCount}
        isDue={isDue}
        user={user}
        authLoading={!authReady}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean SaaS workspace top header */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Beacon</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {SECTION_TITLE[section]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden lg:inline text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {user ? 'Cloud synced' : 'Local workspace'}
            </span>
            <button
              type="button"
              onClick={handleRunDailyCheck}
              disabled={isRunningCheck || isSearching}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRunningCheck ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {isRunningCheck ? 'Checking...' : 'Run daily check'}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {section === 'feed' && (
            <FeedView
              opportunities={opportunities}
              savedIds={savedIds}
              requirements={requirements}
              isDue={isDue}
              isRunningCheck={isRunningCheck}
              isSearching={isSearching}
              pipelineSteps={pipelineSteps}
              sources={sources}
              errorMessage={errorMessage}
              searchNotice={searchNotice}
              onDismissNotice={() => setSearchNotice('')}
              onDismissError={() => setErrorMessage('')}
              onRunDailyCheck={handleRunDailyCheck}
              onLiveSearch={handleLiveSearch}
              onToggleSave={handleToggleSave}
              onGoToRequirements={() => setSection('requirements')}
            />
          )}

          {section === 'saved' && (
            <SavedView
              saved={saved}
              onUpdateSaved={handleUpdateSaved}
              onRemoveSaved={handleRemoveSaved}
              onBrowseFeed={() => setSection('feed')}
            />
          )}

          {section === 'chat' && (
            <ChatView
              messages={chatMessages}
              requirements={requirements}
              saved={saved}
              onMessagesChange={setChatMessages}
            />
          )}

          {section === 'requirements' && (
            <RequirementsView
              requirements={requirements}
              onSave={handleSaveRequirements}
            />
          )}

          {section === 'crawler' && (
            <CrawlerView
              requirements={requirements}
              savedIds={savedIds}
              onToggleSave={handleToggleSave}
              onCrawlSuccess={handleCrawlSuccess}
            />
          )}

          {section === 'reminders' && (
            <RemindersView
              requirements={requirements}
              runs={runs}
              isRunningCheck={isRunningCheck}
              onSave={handleSaveRequirements}
              onRunDailyCheck={handleRunDailyCheck}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BeaconWorkspace />
    </ErrorBoundary>
  );
}
