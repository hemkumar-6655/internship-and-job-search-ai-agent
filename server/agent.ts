import { GoogleGenAI } from '@google/genai';
import {
  buildOpportunityId,
  evaluateMatch,
  isSafeHttpUrl,
} from '../src/utils/matcher';
import type {
  ChatMessage,
  GroundingSource,
  Opportunity,
  OpportunityType,
  SourceMethod,
  UserRequirements,
  WorkMode,
} from '../src/types';
import { searchPublicJobBoards } from './liveBoards';
import type { ScrapedPageData } from './scraper';

const FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_MODEL = 'gemini-helium';
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;

interface CachedSearch {
  expiresAt: number;
  data: {
    opportunities: Opportunity[];
    sources: GroundingSource[];
    queriesExecuted: string[];
    summary: string;
    provider: 'gemini-search' | 'public-apis';
    notice?: string;
  };
}

const searchCache = new Map<string, CachedSearch>();
let googleSearchCooldownUntil = 0;

function getGeminiClient(timeoutMs = 25000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured in the server environment.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
    },
  });
}

export function isRateLimitError(err: unknown): boolean {
  if (!err) return false;
  const status =
    typeof err === 'object' && 'status' in err && typeof err.status === 'number'
      ? err.status
      : typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number'
      ? err.statusCode
      : 0;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /429|resource_exhausted|quota|rate[- ]?limit/i.test(msg);
}

export function isTransientAiError(err: unknown): boolean {
  if (isRateLimitError(err)) return true;
  if (!err) return false;
  const status =
    typeof err === 'object' && 'status' in err && typeof err.status === 'number'
      ? err.status
      : typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number'
      ? err.statusCode
      : 0;
  if (status === 503 || status === 504 || status === 408) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /503|high demand|overloaded|unavailable|timeout|timed out|abort/i.test(msg);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithRetryAndFallback<T>(
  runner: (model: string) => Promise<T>,
  models: string[] = [FAST_MODEL, PRIMARY_MODEL]
): Promise<{ result: T; modelUsed: string }> {
  const attempts: Array<{ model: string; delayMs: number }> = models.map((model, idx) => ({
    model,
    delayMs: idx === 0 ? 0 : 400,
  }));

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const result = await runner(attempt.model);
      return { result, modelUsed: attempt.model };
    } catch (err) {
      lastErr = err;
      if (!isTransientAiError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function normalizeType(value: unknown): OpportunityType {
  const str = String(value ?? '').toLowerCase();
  if (str.includes('co-op') || str.includes('coop')) return 'co-op';
  if (str.includes('new-grad') || str.includes('new grad') || str.includes('entry') || str.includes('graduate')) {
    return 'new-grad';
  }
  if (str.includes('fellow')) return 'fellowship';
  if (str.includes('part')) return 'part-time';
  return 'internship';
}

function normalizeWorkMode(value: unknown): WorkMode {
  const str = String(value ?? '').toLowerCase();
  if (str.includes('remote')) return 'remote';
  if (str.includes('hybrid')) return 'hybrid';
  if (str.includes('onsite') || str.includes('on-site') || str.includes('in-person') || str.includes('office')) {
    return 'onsite';
  }
  return 'unspecified';
}

function extractJsonArray(rawText: string): Array<Record<string, unknown>> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray((parsed as Record<string, unknown>).opportunities)) {
      return (parsed as { opportunities: Array<Record<string, unknown>> }).opportunities;
    }
  } catch {
    const start = candidate.indexOf('[');
    const end = candidate.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(candidate.slice(start, end + 1));
        if (Array.isArray(sliced)) return sliced;
      } catch {
        return [];
      }
    }
  }
  return [];
}

function sanitizeOpportunities(
  rawItems: Array<Record<string, unknown>>,
  req: UserRequirements,
  method: SourceMethod,
  defaultSourceName: string,
  fallbackUrl = ''
): Opportunity[] {
  const nowIso = new Date().toISOString();
  const out: Opportunity[] = [];

  for (const item of rawItems.slice(0, 15)) {
    const title = String(item.title ?? '').trim().slice(0, 200);
    const company = String(item.company ?? '').trim().slice(0, 160);
    if (!title || !company) continue;

    const rawUrl = String(item.sourceUrl ?? item.url ?? fallbackUrl).trim();
    const safeUrl = isSafeHttpUrl(rawUrl) ? rawUrl.slice(0, 1000) : isSafeHttpUrl(fallbackUrl) ? fallbackUrl : '';
    const skills = Array.isArray(item.skills)
      ? item.skills.map((s) => String(s ?? '').trim().slice(0, 60)).filter(Boolean).slice(0, 12)
      : [];

    const draft: Opportunity = {
      id: buildOpportunityId(company, title, safeUrl),
      title,
      company,
      type: normalizeType(item.type),
      location: String(item.location ?? 'Not specified').trim().slice(0, 160),
      workMode: normalizeWorkMode(item.workMode ?? item.location),
      stipend: String(item.stipend ?? item.compensation ?? 'Not listed').trim().slice(0, 120),
      deadline: String(item.deadline ?? 'Rolling').trim().slice(0, 40),
      summary: String(item.summary ?? '').trim().slice(0, 1000),
      eligibility: String(item.eligibility ?? '').trim().slice(0, 360),
      skills,
      sourceUrl: safeUrl,
      sourceName: String(item.sourceName ?? defaultSourceName).trim().slice(0, 120),
      sourceMethod: method,
      matchScore: 0,
      matchReasons: [],
      discoveredAt: nowIso,
      isNew: true,
    };

    const match = evaluateMatch(draft, req);
    draft.matchScore = match.score;
    draft.matchReasons = match.reasons;
    out.push(draft);
  }

  return out.sort((a, b) => b.matchScore - a.matchScore);
}

function buildSearchCacheKey(req: UserRequirements, customQuery?: string): string {
  return JSON.stringify({
    q: (customQuery || '').trim().toLowerCase(),
    r: req.roles.map((s) => s.toLowerCase()).sort(),
    s: req.skills.map((s) => s.toLowerCase()).sort(),
    t: [...req.opportunityTypes].sort(),
    w: [...req.workModes].sort(),
    l: req.locations.map((s) => s.toLowerCase()).sort(),
    g: req.graduationYear,
  });
}

export function buildDeterministicOpportunitiesFromPage(
  page: ScrapedPageData,
  req: UserRequirements,
  method: 'crawl' | 'browser'
): Opportunity[] {
  let hostname = page.url;
  try {
    hostname = new URL(page.url).hostname.replace(/^www\./, '');
  } catch {
    // keep raw url
  }

  const rawFromJsonLd: Array<Record<string, unknown>> = page.jsonLdJobs.map((job) => ({
    title: job.title,
    company: job.company || hostname,
    location: job.location || 'See posting',
    workMode: (job.location || '').toLowerCase().includes('remote') ? 'remote' : 'unspecified',
    deadline: job.validThrough || 'Rolling',
    summary: job.description || `Extracted from structured JobPosting markup on ${hostname}.`,
    sourceUrl: job.url || page.url,
    sourceName: `${method === 'browser' ? 'Browser' : 'Crawler'} · ${hostname}`,
    type: job.title,
    skills: [],
  }));

  if (rawFromJsonLd.length > 0) {
    return sanitizeOpportunities(rawFromJsonLd, req, method, hostname, page.url);
  }

  const fromLinks: Array<Record<string, unknown>> = page.discoveredLinks.slice(0, 10).map((link) => ({
    title: link.text,
    company: hostname,
    location: 'See posting',
    workMode: link.text.toLowerCase().includes('remote') ? 'remote' : 'unspecified',
    deadline: 'Rolling',
    summary: `Career link extracted directly from ${page.pageTitle || hostname}. Open the posting for full details.`,
    sourceUrl: link.url,
    sourceName: `${method === 'browser' ? 'Browser' : 'Crawler'} · ${hostname}`,
    type: link.text,
    skills: [],
  }));

  return sanitizeOpportunities(fromLinks, req, method, hostname, page.url);
}

export async function searchOpportunitiesWithGemini(
  req: UserRequirements,
  customQuery?: string
): Promise<{
  opportunities: Opportunity[];
  sources: GroundingSource[];
  queriesExecuted: string[];
  summary: string;
  provider: 'gemini-search' | 'public-apis' | 'cache';
  notice?: string;
}> {
  const cacheKey = buildSearchCacheKey(req, customQuery);
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      provider: 'cache',
    };
  }

  const rolesText = req.roles.length ? req.roles.join(', ') : 'Software Engineer Intern, Data Intern, Product Intern';
  const skillsText = req.skills.length ? req.skills.join(', ') : 'Python, TypeScript, SQL';
  const typesText = req.opportunityTypes.length ? req.opportunityTypes.join(', ') : 'internship, new-grad';
  const locationsText = req.locations.length ? req.locations.join(', ') : 'Remote or major tech hubs';
  const gradText = req.graduationYear ? `Class of ${req.graduationYear}` : 'current university students';
  const queryFocus = customQuery?.trim()
    ? customQuery.trim().slice(0, 240)
    : `${rolesText} ${typesText} for ${gradText}`;

  let geminiError: unknown = null;
  const searchOnCooldown = Date.now() < googleSearchCooldownUntil;

  if (process.env.GEMINI_API_KEY && !searchOnCooldown) {
    try {
      const ai = getGeminiClient(18000);
      const prompt = `Search the live web for currently open student job notifications, internships, co-ops, fellowships, or new-grad programs matching these requirements:
- Focus query: ${queryFocus}
- Roles: ${rolesText}
- Opportunity types: ${typesText}
- Skills: ${skillsText}
- Preferred work modes: ${req.workModes.join(', ') || 'any'}
- Preferred locations: ${locationsText}
- Student profile: ${req.major || 'University student'}, ${gradText}
- Minimum compensation target: ${req.minStipend || 'Any paid or listed'}
- Exclude: ${req.excludedKeywords.join(', ') || 'None'}

Return 6 to 10 real, verifiable, currently posted or recently listed opportunities from authoritative career pages, university boards, Greenhouse, Lever, Ashby, YC Jobs, LinkedIn, or company student programs.
Include only opportunities supported by your search results with their real URLs. Do NOT invent URLs or listings.

Respond with a single JSON code block containing an array of objects with these exact fields:
- title (string)
- company (string)
- type ("internship" | "new-grad" | "co-op" | "fellowship" | "part-time")
- location (string)
- workMode ("remote" | "hybrid" | "onsite" | "unspecified")
- stipend (string, e.g. "$45/hr" or "Not listed")
- deadline (string, ISO date YYYY-MM-DD if known, otherwise "Rolling")
- summary (string, 1-2 concise sentences)
- eligibility (string, degree/grad year requirement)
- skills (array of strings)
- sourceUrl (string, direct verified URL from search results)
- sourceName (string, e.g. company careers site or job board name)`;

      // Use a single fast attempt here so we can immediately fall back to live public job-board APIs instead of stalling
      const { result: interaction, modelUsed } = await runWithRetryAndFallback(
        (model) =>
          ai.interactions.create({
            model,
            input: prompt,
            system_instruction:
              'You are Beacon, a student career research agent. Rely strictly on live Google Search tool results and only include real opportunities with verified links from those results. Output clean JSON inside a ```json``` block.',
            tools: [{ type: 'google_search' }],
            store: false,
          }),
        [FAST_MODEL]
      );

      const sourcesByUrl = new Map<string, GroundingSource>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && isSafeHttpUrl(ann.url)) {
                  sourcesByUrl.set(ann.url, { url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }

      const outputText = interaction.output_text ?? '';
      const rawItems = extractJsonArray(outputText);
      const sources = Array.from(sourcesByUrl.values());
      const opportunities = sanitizeOpportunities(
        rawItems,
        req,
        'search',
        'Google Search',
        sources[0]?.url || ''
      );

      if (opportunities.length > 0) {
        googleSearchCooldownUntil = 0;
        const data = {
          opportunities,
          sources,
          queriesExecuted: [queryFocus],
          summary: `Found ${opportunities.length} grounded opportunities from ${sources.length} web sources.`,
          provider: 'gemini-search' as const,
          notice:
            modelUsed === FAST_MODEL
              ? undefined
              : 'Used alternate Gemini model tier for live search.',
        };
        if (searchCache.size >= 50) {
          const oldestKey = searchCache.keys().next().value;
          if (oldestKey) searchCache.delete(oldestKey);
        }
        searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, data });
        return data;
      }
    } catch (err) {
      geminiError = err;
      if (isTransientAiError(err)) {
        googleSearchCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
      }
    }
  }

  // Fallback to real live public job-board APIs when Gemini search quota (429) or key is unavailable
  const publicResults = await searchPublicJobBoards(req, customQuery);
  if (publicResults.opportunities.length > 0) {
    const notice = searchOnCooldown || isRateLimitError(geminiError)
      ? 'Google Search grounding hit its API quota limit (429), so Beacon switched to live public job-board APIs (Remotive & Arbeitnow). To restore Google Search grounding, check your plan or select a billed API key in Settings > Secrets.'
      : isTransientAiError(geminiError)
      ? 'Google Search grounding is temporarily busy, so Beacon switched to live public job-board APIs (Remotive & Arbeitnow).'
      : !process.env.GEMINI_API_KEY
      ? 'Showing live postings from public job-board APIs (Remotive & Arbeitnow).'
      : 'Showing live postings from public job-board APIs (Remotive & Arbeitnow) because Google Search returned no structured matches.';

    const data = {
      ...publicResults,
      provider: 'public-apis' as const,
      notice,
    };
    if (searchCache.size >= 50) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, { expiresAt: Date.now() + 3 * 60 * 1000, data });
    return data;
  }

  if (geminiError) {
    throw geminiError;
  }
  return {
    ...publicResults,
    provider: 'public-apis',
    notice: 'No matching postings were returned right now. Try broadening your query or adding watched career page URLs in Requirements.',
  };
}

export async function extractOpportunitiesFromScrapedPage(
  page: ScrapedPageData,
  req: UserRequirements,
  method: 'crawl' | 'browser'
): Promise<{ opportunities: Opportunity[]; warning?: string }> {
  if (!process.env.GEMINI_API_KEY) {
    return {
      opportunities: buildDeterministicOpportunitiesFromPage(page, req, method),
      warning: 'Gemini key is not configured, showing structured JSON-LD postings and links extracted directly from the page.',
    };
  }

  const ai = getGeminiClient();

  const condensedLinks = page.discoveredLinks
    .slice(0, 30)
    .map((l) => `- ${l.text} => ${l.url}`)
    .join('\n');

  const jsonLdSummary = page.jsonLdJobs.length
    ? JSON.stringify(page.jsonLdJobs.slice(0, 15))
    : 'None found';

  const prompt = `Analyze this real scraped career page and extract any student jobs, internships, co-ops, fellowships, or early-career openings visible in the content or links.

Target page URL: ${page.url}
Page title: ${page.pageTitle}
Meta description: ${page.description}
Student preferences:
- Roles: ${req.roles.join(', ') || 'Any student/intern role'}
- Skills: ${req.skills.join(', ') || 'Any'}
- Types: ${req.opportunityTypes.join(', ') || 'internship, new-grad'}

Structured JSON-LD JobPostings found:
${jsonLdSummary}

Job-related links extracted (${page.discoveredLinks.length}):
${condensedLinks || 'None'}

Rendered page text excerpt:
${page.textExcerpt.slice(0, 8500)}

Extract up to 10 concrete job or internship opportunities directly supported by this page content/links. Do NOT fabricate postings that do not appear in the scraped text, JSON-LD, or links. If the page is a directory/listing with few details, use the real link URL and mark unknown fields honestly as "Not listed" or "Rolling".`;

  try {
    const { result: interaction } = await runWithRetryAndFallback((model) =>
      ai.interactions.create({
        model,
        input: prompt,
        system_instruction:
          'You extract structured student job and internship postings strictly from provided scraped HTML/DOM text and links. Never hallucinate companies or URLs.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                company: { type: 'string' },
                type: { type: 'string', enum: ['internship', 'new-grad', 'co-op', 'fellowship', 'part-time'] },
                location: { type: 'string' },
                workMode: { type: 'string', enum: ['remote', 'hybrid', 'onsite', 'unspecified'] },
                stipend: { type: 'string' },
                deadline: { type: 'string' },
                summary: { type: 'string' },
                eligibility: { type: 'string' },
                skills: { type: 'array', items: { type: 'string' } },
                sourceUrl: { type: 'string' },
                sourceName: { type: 'string' },
              },
              required: ['title', 'company', 'type', 'location', 'workMode', 'summary', 'sourceUrl'],
            },
          },
        },
      })
    );

    const text = interaction.output_text?.trim() || '[]';
    const rawItems = extractJsonArray(text);
    let hostname = page.url;
    try {
      hostname = new URL(page.url).hostname.replace(/^www\./, '');
    } catch {
      // keep raw url
    }

    return {
      opportunities: sanitizeOpportunities(
        rawItems,
        req,
        method,
        method === 'browser' ? `Browser · ${hostname}` : `Crawler · ${hostname}`,
        page.url
      ),
    };
  } catch (err) {
    if (isTransientAiError(err)) {
      return {
        opportunities: buildDeterministicOpportunitiesFromPage(page, req, method),
        warning: isRateLimitError(err)
          ? 'AI enrichment hit its rate limit (429), so Beacon extracted structured JSON-LD jobs and career links directly from the page HTML.'
          : 'AI enrichment is temporarily busy, so Beacon extracted structured JSON-LD jobs and career links directly from the page HTML.',
      };
    }
    throw err;
  }
}

export async function chatWithCareerAgent(
  messages: ChatMessage[],
  req: UserRequirements,
  savedSummary: Array<{ title: string; company: string; status: string; deadline: string }>
): Promise<{ reply: string; modelUsed: string }> {
  const ai = getGeminiClient();

  const savedContext =
    savedSummary.length > 0
      ? savedSummary
          .slice(0, 8)
          .map((s) => `- ${s.title} at ${s.company} (Status: ${s.status}, Due: ${s.deadline || 'Rolling'})`)
          .join('\n')
      : 'None saved yet.';

  const systemInstruction = `You are Beacon Career Advisor, a sharp, practical assistant helping university students clear doubts about jobs, internships, eligibility, resumes, cold emails, referrals, interviews, and deadlines.

Current student profile:
- Major: ${req.major || 'Not specified'}
- Graduation year: ${req.graduationYear || 'Not specified'}
- Target roles: ${req.roles.join(', ') || 'Not specified'}
- Skills: ${req.skills.join(', ') || 'Not specified'}
- Opportunity types: ${req.opportunityTypes.join(', ') || 'internship, new-grad'}
- Preferred locations: ${req.locations.join(', ') || 'Flexible'}
- Work modes: ${req.workModes.join(', ') || 'Flexible'}
- Minimum compensation: ${req.minStipend || 'Not specified'}

Saved opportunities in tracker:
${savedContext}

Guidelines:
- Give concise, clear, structured advice directly answering the student's doubt.
- Use short paragraphs and plain bullet lists (no heavy markdown tables or LaTeX math markup like $\rightarrow$; use Unicode arrows like → instead).
- Be honest if a specific live deadline or company policy needs to be verified on the official careers page.
- Never fabricate job URLs or pretend to have applied on the student's behalf.`;

  const turnSteps = messages
    .slice(-12)
    .map((m) =>
      m.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 2000) }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text.slice(0, 3000) }] }
    );

  const { result: interaction, modelUsed } = await runWithRetryAndFallback((model) =>
    ai.interactions.create({
      model,
      input: turnSteps,
      system_instruction: systemInstruction,
      store: false,
    })
  );

  const reply = interaction.output_text?.trim();
  if (!reply) {
    throw new Error('The assistant returned an empty response. Please try rephrasing your question.');
  }

  return { reply, modelUsed };
}
