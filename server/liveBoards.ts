import * as cheerio from 'cheerio';
import { buildOpportunityId, evaluateMatch, isSafeHttpUrl } from '../src/utils/matcher';
import type { GroundingSource, Opportunity, OpportunityType, UserRequirements, WorkMode } from '../src/types';

function stripHtmlToText(html: string, maxLen = 400): string {
  if (!html) return '';
  const $ = cheerio.load(html);
  return $.text().replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function inferType(title: string, jobType: string, tags: string[]): OpportunityType {
  const hay = `${title} ${jobType} ${tags.join(' ')}`.toLowerCase();
  if (hay.includes('co-op') || hay.includes('coop') || hay.includes('werkstudent')) return 'co-op';
  if (hay.includes('fellow')) return 'fellowship';
  if (hay.includes('intern') || hay.includes('trainee') || hay.includes('praktik')) return 'internship';
  if (hay.includes('part-time') || hay.includes('part_time') || hay.includes('part time')) return 'part-time';
  if (hay.includes('junior') || hay.includes('grad') || hay.includes('entry') || hay.includes('associate')) {
    return 'new-grad';
  }
  return 'new-grad';
}

function inferWorkMode(location: string, isRemote: boolean): WorkMode {
  const loc = location.toLowerCase();
  if (isRemote || loc.includes('remote') || loc.includes('anywhere') || loc.includes('worldwide')) {
    return 'remote';
  }
  if (loc.includes('hybrid')) return 'hybrid';
  return location.trim() ? 'onsite' : 'unspecified';
}

function buildSearchTokens(req: UserRequirements, customQuery?: string): string[] {
  const raw = customQuery?.trim()
    ? customQuery
    : [...req.roles, ...req.skills.slice(0, 4)].join(' ');
  const stopWords = new Set(['and', 'for', 'the', 'with', 'new', 'job', 'jobs', 'role', 'roles', 'program', 'programs', 'student', 'students']);
  return Array.from(
    new Set(
      raw
        .toLowerCase()
        .split(/[^a-z0-9+#.]+/)
        .filter((t) => t.length >= 2 && !stopWords.has(t))
    )
  ).slice(0, 10);
}

interface RemotiveJob {
  title?: string;
  company_name?: string;
  url?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

interface ArbeitnowJob {
  title?: string;
  company_name?: string;
  url?: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  remote?: boolean;
  description?: string;
  created_at?: number;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BeaconStudentAgent/1.0 (+career-discovery)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPublicJobBoards(
  req: UserRequirements,
  customQuery?: string
): Promise<{
  opportunities: Opportunity[];
  sources: GroundingSource[];
  queriesExecuted: string[];
  summary: string;
}> {
  const tokens = buildSearchTokens(req, customQuery);
  const queryLabel = customQuery?.trim() || (tokens.slice(0, 4).join(' ') || 'software intern');
  const remotiveQuery = encodeURIComponent(tokens.slice(0, 2).join(' ') || 'software');

  const [remotiveData, arbeitnowData] = await Promise.all([
    fetchJsonWithTimeout<{ jobs?: RemotiveJob[] }>(
      `https://remotive.com/api/remote-jobs?search=${remotiveQuery}&limit=40`
    ),
    fetchJsonWithTimeout<{ data?: ArbeitnowJob[] }>(
      'https://www.arbeitnow.com/api/job-board-api'
    ),
  ]);

  const nowIso = new Date().toISOString();
  const candidates: Opportunity[] = [];
  const sourcesMap = new Map<string, GroundingSource>();

  const scoreRelevance = (haystack: string): number => {
    let hits = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) hits += 1;
    }
    if (/(intern|junior|grad|entry|student|co-op|coop|fellow|working student|werkstudent|trainee)/i.test(haystack)) {
      hits += 2;
    }
    return hits;
  };

  if (Array.isArray(remotiveData?.jobs)) {
    sourcesMap.set('https://remotive.com/remote-jobs', {
      url: 'https://remotive.com/remote-jobs',
      title: 'Remotive Remote Jobs API',
    });
    const ranked = remotiveData.jobs
      .filter((j) => j.title && j.company_name && j.url && isSafeHttpUrl(j.url))
      .map((j) => ({
        job: j,
        rel: scoreRelevance(`${j.title} ${j.category || ''} ${(j.tags || []).join(' ')} ${j.candidate_required_location || ''}`.toLowerCase()),
      }))
      .sort((a, b) => b.rel - a.rel)
      .slice(0, 12);

    for (const { job } of ranked) {
      const title = String(job.title).trim().slice(0, 200);
      const company = String(job.company_name).trim().slice(0, 160);
      const url = String(job.url).trim().slice(0, 1000);
      const tags = Array.isArray(job.tags) ? job.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
      const draft: Opportunity = {
        id: buildOpportunityId(company, title, url),
        title,
        company,
        type: inferType(title, String(job.job_type || ''), tags),
        location: String(job.candidate_required_location || 'Remote').trim().slice(0, 160),
        workMode: 'remote',
        stipend: String(job.salary || 'Not listed').trim().slice(0, 120),
        deadline: 'Rolling',
        summary: stripHtmlToText(String(job.description || ''), 380) || 'Open posting fetched from Remotive.',
        eligibility: 'Verify degree or graduation-year eligibility on the posting.',
        skills: tags,
        sourceUrl: url,
        sourceName: 'Remotive (Live API)',
        sourceMethod: 'search',
        matchScore: 0,
        matchReasons: [],
        discoveredAt: job.publication_date || nowIso,
        isNew: true,
      };
      const match = evaluateMatch(draft, req);
      draft.matchScore = match.score;
      draft.matchReasons = match.reasons;
      candidates.push(draft);
    }
  }

  if (Array.isArray(arbeitnowData?.data)) {
    sourcesMap.set('https://www.arbeitnow.com/', {
      url: 'https://www.arbeitnow.com/',
      title: 'Arbeitnow Job Board API',
    });
    const ranked = arbeitnowData.data
      .filter((j) => j.title && j.company_name && j.url && isSafeHttpUrl(j.url))
      .map((j) => ({
        job: j,
        rel: scoreRelevance(`${j.title} ${(j.tags || []).join(' ')} ${(j.job_types || []).join(' ')} ${j.location || ''}`.toLowerCase()),
      }))
      .sort((a, b) => b.rel - a.rel)
      .slice(0, 12);

    for (const { job } of ranked) {
      const title = String(job.title).trim().slice(0, 200);
      const company = String(job.company_name).trim().slice(0, 160);
      const url = String(job.url).trim().slice(0, 1000);
      const tags = Array.isArray(job.tags) ? job.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
      const jobTypeStr = Array.isArray(job.job_types) ? job.job_types.join(' ') : '';
      const location = String(job.location || (job.remote ? 'Remote' : 'Not specified')).trim().slice(0, 160);
      const draft: Opportunity = {
        id: buildOpportunityId(company, title, url),
        title,
        company,
        type: inferType(title, jobTypeStr, tags),
        location,
        workMode: inferWorkMode(location, Boolean(job.remote)),
        stipend: 'Not listed',
        deadline: 'Rolling',
        summary: stripHtmlToText(String(job.description || ''), 380) || 'Open posting fetched from Arbeitnow.',
        eligibility: 'Verify degree or graduation-year eligibility on the posting.',
        skills: tags,
        sourceUrl: url,
        sourceName: 'Arbeitnow (Live API)',
        sourceMethod: 'search',
        matchScore: 0,
        matchReasons: [],
        discoveredAt: job.created_at ? new Date(job.created_at * 1000).toISOString() : nowIso,
        isNew: true,
      };
      const match = evaluateMatch(draft, req);
      draft.matchScore = match.score;
      draft.matchReasons = match.reasons;
      candidates.push(draft);
    }
  }

  // Filter out hard-excluded 0% items only if we have plenty of other matches
  const nonExcluded = candidates.filter((c) => !c.matchReasons.some((r) => r.startsWith('Excluded keyword')));
  const finalPool = (nonExcluded.length > 0 ? nonExcluded : candidates)
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 12);

  return {
    opportunities: finalPool,
    sources: Array.from(sourcesMap.values()),
    queriesExecuted: [queryLabel],
    summary: `Found ${finalPool.length} live postings from public job-board APIs (Remotive & Arbeitnow).`,
  };
}
