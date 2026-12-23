import { GoogleGenAI } from '@google/genai';
import {
  buildOpportunityId,
  evaluateMatch,
  isSafeHttpUrl,
} from '../src/utils/matcher';
import type {
  GroundingSource,
  Opportunity,
  OpportunityType,
  SourceMethod,
  UserRequirements,
  WorkMode,
} from '../src/types';
import type { ScrapedPageData } from './scraper';

const MODEL = 'gemini-helium';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured in the server environment.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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

export async function searchOpportunitiesWithGemini(
  req: UserRequirements,
  customQuery?: string
): Promise<{
  opportunities: Opportunity[];
  sources: GroundingSource[];
  queriesExecuted: string[];
  summary: string;
}> {
  const ai = getGeminiClient();
  const rolesText = req.roles.length ? req.roles.join(', ') : 'Software Engineer Intern, Data Intern, Product Intern';
  const skillsText = req.skills.length ? req.skills.join(', ') : 'Python, TypeScript, SQL';
  const typesText = req.opportunityTypes.length ? req.opportunityTypes.join(', ') : 'internship, new-grad';
  const locationsText = req.locations.length ? req.locations.join(', ') : 'Remote or major tech hubs';
  const gradText = req.graduationYear ? `Class of ${req.graduationYear}` : 'current university students';
  const queryFocus = customQuery?.trim()
    ? customQuery.trim().slice(0, 240)
    : `${rolesText} ${typesText} for ${gradText}`;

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

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: prompt,
    system_instruction:
      'You are Beacon, a student career research agent. Rely strictly on live Google Search tool results and only include real opportunities with verified links from those results. Output clean JSON inside a ```json``` block.',
    tools: [{ type: 'google_search' }],
    store: false,
  });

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

  return {
    opportunities,
    sources,
    queriesExecuted: [queryFocus],
    summary: `Found ${opportunities.length} grounded opportunities from ${sources.length} web sources.`,
  };
}

export async function extractOpportunitiesFromScrapedPage(
  page: ScrapedPageData,
  req: UserRequirements,
  method: 'crawl' | 'browser'
): Promise<Opportunity[]> {
  // Fast deterministic path if JSON-LD JobPosting entries are already present AND no Gemini call needed?
  // Enrich with Gemini so summaries, skills, workMode, and eligibility are accurately extracted.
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

  const interaction = await ai.interactions.create({
    model: MODEL,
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
  });

  const text = interaction.output_text?.trim() || '[]';
  const rawItems = extractJsonArray(text);
  let hostname = page.url;
  try {
    hostname = new URL(page.url).hostname.replace(/^www\./, '');
  } catch {
    // keep raw url
  }

  return sanitizeOpportunities(
    rawItems,
    req,
    method,
    method === 'browser' ? `Browser · ${hostname}` : `Crawler · ${hostname}`,
    page.url
  );
}
