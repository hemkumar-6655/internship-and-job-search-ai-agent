import type { Opportunity, SavedOpportunity, UserRequirements } from '../types';

export interface MatchEvaluation {
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string[];
  excludedBy?: string;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function slugifyId(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);
  return cleaned || `opp-${Date.now()}`;
}

export function buildOpportunityId(company: string, title: string, sourceUrl?: string): string {
  const raw = `${company}-${title}-${sourceUrl ? sourceUrl.slice(0, 60) : ''}`;
  let hash = 5381;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) + hash) + raw.charCodeAt(i);
    hash = hash & 0xffffffff;
  }
  const suffix = Math.abs(hash).toString(36).slice(0, 8);
  const base = slugifyId(`${company}-${title}`).slice(0, 72);
  return `${base}-${suffix}`.replace(/[^a-z0-9_-]/g, '').slice(0, 120);
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function evaluateMatch(
  opportunity: Omit<Opportunity, 'matchScore' | 'matchReasons'> & { matchScore?: number; matchReasons?: string[] },
  req: UserRequirements
): MatchEvaluation {
  const haystack = normalize(
    [
      opportunity.title,
      opportunity.company,
      opportunity.summary,
      opportunity.eligibility,
      opportunity.location,
      opportunity.workMode,
      opportunity.type,
      ...opportunity.skills,
    ].join(' ')
  );

  // Check hard exclusions first
  for (const kw of req.excludedKeywords) {
    const term = normalize(kw);
    if (term && haystack.includes(term)) {
      return {
        score: 0,
        matchedSkills: [],
        missingSkills: req.skills,
        reasons: [`Excluded keyword matched: "${kw}"`],
        excludedBy: kw,
      };
    }
  }

  let score = 0;
  const reasons: string[] = [];

  // 1. Opportunity Type (20 pts)
  if (req.opportunityTypes.length === 0 || req.opportunityTypes.includes(opportunity.type)) {
    score += 20;
    reasons.push(`Matches ${opportunity.type} track`);
  }

  // 2. Role keyword match (25 pts)
  const titleAndSummary = normalize(`${opportunity.title} ${opportunity.summary}`);
  const matchedRoles = req.roles.filter((r) => {
    const term = normalize(r);
    if (!term) return false;
    if (titleAndSummary.includes(term)) return true;
    const tokens = term.split(/\s+/).filter((t) => t.length > 2);
    return tokens.length > 0 && tokens.every((t) => titleAndSummary.includes(t));
  });
  if (req.roles.length === 0) {
    score += 15;
  } else if (matchedRoles.length > 0) {
    score += Math.min(25, 17 + matchedRoles.length * 4);
    reasons.push(`Role match: ${matchedRoles.slice(0, 2).join(', ')}`);
  }

  // 3. Skills overlap (35 pts)
  const oppSkillsNorm = opportunity.skills.map(normalize);
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const skill of req.skills) {
    const norm = normalize(skill);
    if (!norm) continue;
    const inSkills = oppSkillsNorm.some((os) => os.includes(norm) || norm.includes(os));
    const inText = haystack.includes(norm);
    if (inSkills || inText) {
      matchedSkills.push(skill);
    } else {
      missingSkills.push(skill);
    }
  }
  if (req.skills.length === 0) {
    score += 20;
  } else if (matchedSkills.length > 0) {
    const ratio = matchedSkills.length / Math.min(req.skills.length, Math.max(4, matchedSkills.length + 1));
    score += Math.round(Math.min(1, ratio) * 35);
    reasons.push(`Skills: ${matchedSkills.slice(0, 3).join(', ')}`);
  }

  // 4. Work Mode & Location (20 pts)
  const preferredRemote = req.workModes.includes('remote');
  const matchesWorkMode =
    req.workModes.length === 0 ||
    opportunity.workMode === 'unspecified' ||
    req.workModes.includes(opportunity.workMode);

  const oppLoc = normalize(opportunity.location);
  const matchedLocation =
    req.locations.length === 0 ||
    (preferredRemote && opportunity.workMode === 'remote') ||
    req.locations.some((loc) => loc.trim() && oppLoc.includes(normalize(loc)));

  if (matchesWorkMode) {
    score += 10;
    if (opportunity.workMode !== 'unspecified') {
      reasons.push(`${opportunity.workMode[0].toUpperCase()}${opportunity.workMode.slice(1)} preference`);
    }
  }
  if (matchedLocation) {
    score += 10;
    if (req.locations.length > 0 && opportunity.location) {
      const hit = req.locations.find((loc) => oppLoc.includes(normalize(loc)));
      if (hit) reasons.push(`Location: ${hit}`);
    }
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    matchedSkills,
    missingSkills,
    reasons: reasons.slice(0, 5),
  };
}

export function scoreOpportunities(opportunities: Opportunity[], req: UserRequirements): Opportunity[] {
  return opportunities
    .map((opp) => {
      const evalResult = evaluateMatch(opp, req);
      return {
        ...opp,
        matchScore: evalResult.score,
        matchReasons: evalResult.reasons,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}

export function deduplicateOpportunities(items: Opportunity[]): Opportunity[] {
  const seen = new Map<string, Opportunity>();
  for (const item of items) {
    const key = `${normalize(item.company)}::${normalize(item.title)}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
      continue;
    }
    // Prefer richer / higher-scored non-sample item
    const existingRank = (existing.sourceMethod === 'sample' ? 0 : 100) + existing.matchScore + (existing.sourceUrl ? 10 : 0);
    const incomingRank = (item.sourceMethod === 'sample' ? 0 : 100) + item.matchScore + (item.sourceUrl ? 10 : 0);
    if (incomingRank > existingRank) {
      seen.set(key, item);
    }
  }
  return Array.from(seen.values());
}

export function isDailyCheckDue(
  lastCheckedAt: string,
  reminderTime: string,
  reminderEnabled: boolean,
  now: Date = new Date()
): boolean {
  if (!reminderEnabled) return false;
  if (!lastCheckedAt) return true;

  const last = new Date(lastCheckedAt);
  if (Number.isNaN(last.getTime())) return true;

  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(reminderTime);
  const hour = match ? Number(match[1]) : 9;
  const minute = match ? Number(match[2]) : 0;

  const todayScheduled = new Date(now);
  todayScheduled.setHours(hour, minute, 0, 0);

  // If today's check time has passed and last check was before today's scheduled time, check is due.
  if (now.getTime() >= todayScheduled.getTime() && last.getTime() < todayScheduled.getTime()) {
    return true;
  }

  // Also due if more than 24 hours have passed since last check.
  const hoursSince = (now.getTime() - last.getTime()) / (1000 * 60 * 60);
  return hoursSince >= 24;
}

export function getNextReminderLabel(reminderTime: string, lastCheckedAt: string, now: Date = new Date()): string {
  if (!lastCheckedAt) return 'Due now';
  const last = new Date(lastCheckedAt);
  if (Number.isNaN(last.getTime())) return 'Due now';

  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(reminderTime);
  const hour = match ? Number(match[1]) : 9;
  const minute = match ? Number(match[2]) : 0;

  const todaySlot = new Date(now);
  todaySlot.setHours(hour, minute, 0, 0);

  const ranTodayAfterSlot = last.getTime() >= todaySlot.getTime();
  const hoursSince = (now.getTime() - last.getTime()) / (1000 * 60 * 60);

  if ((now.getTime() >= todaySlot.getTime() && !ranTodayAfterSlot) || hoursSince >= 24) {
    return 'Due now';
  }

  const target = new Date(todaySlot);
  if (now.getTime() >= todaySlot.getTime() && ranTodayAfterSlot) {
    target.setDate(target.getDate() + 1);
  }

  const dayLabel = target.toDateString() === now.toDateString() ? 'Today' : 'Tomorrow';
  return `${dayLabel} at ${reminderTime}`;
}

export function formatDeadlineLabel(deadline: string): string {
  if (!deadline || deadline.trim().toLowerCase() === 'rolling') return 'Rolling';
  const parsed = new Date(deadline);
  if (Number.isNaN(parsed.getTime())) return deadline;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function daysUntilDeadline(deadline: string, now: Date = new Date()): number | null {
  if (!deadline || deadline.trim().toLowerCase() === 'rolling') return null;
  const parsed = new Date(deadline);
  if (Number.isNaN(parsed.getTime())) return null;
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  return Math.round((startOfTarget - startOfNow) / (1000 * 60 * 60 * 24));
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function formatIcsDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00Z`;
}

export function buildDailyReminderIcs(req: UserRequirements): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(req.reminderTime);
  const hour = match ? Number(match[1]) : 9;
  const minute = match ? Number(match[2]) : 0;

  const start = new Date();
  start.setHours(hour, minute, 0, 0);
  if (start.getTime() < Date.now()) {
    start.setDate(start.getDate() + 1);
  }
  const end = new Date(start.getTime() + 15 * 60 * 1000);

  const rolesSummary = req.roles.length ? req.roles.join(', ') : 'Student jobs & internships';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Beacon//Student Career Agent//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:beacon-daily-check-${Date.now()}@beacon.local`,
    `DTSTAMP:${formatIcsDateTime(new Date())}`,
    `DTSTART:${formatIcsDateTime(start)}`,
    `DTEND:${formatIcsDateTime(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeIcsText('Beacon Daily Job & Internship Check')}`,
    `DESCRIPTION:${escapeIcsText(`Review new opportunities matching: ${rolesSummary}. Skills: ${req.skills.join(', ')}.`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function buildDeadlineIcs(opportunity: SavedOpportunity): string {
  const baseDate = opportunity.reminderDate || opportunity.deadline;
  const parsed = baseDate ? new Date(baseDate) : new Date(Date.now() + 3 * 86400000);
  const validDate = Number.isNaN(parsed.getTime()) ? new Date(Date.now() + 3 * 86400000) : parsed;
  validDate.setHours(10, 0, 0, 0);
  const end = new Date(validDate.getTime() + 30 * 60 * 1000);

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Beacon//Student Career Agent//EN',
    'BEGIN:VEVENT',
    `UID:beacon-opp-${slugifyId(opportunity.id)}@beacon.local`,
    `DTSTAMP:${formatIcsDateTime(new Date())}`,
    `DTSTART:${formatIcsDateTime(validDate)}`,
    `DTEND:${formatIcsDateTime(end)}`,
    `SUMMARY:${escapeIcsText(`Apply: ${opportunity.title} — ${opportunity.company}`)}`,
    `DESCRIPTION:${escapeIcsText(`${opportunity.summary}\nSource: ${opportunity.sourceUrl}`)}`,
    opportunity.sourceUrl ? `URL:${opportunity.sourceUrl}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

export function buildPlaywrightWorkflowScript(req: UserRequirements): string {
  const urls = req.watchUrls.length
    ? req.watchUrls
    : ['https://boards.greenhouse.io/embed/job_board?for=stripe'];
  const keywords = req.roles.length ? req.roles : ['software intern', 'new grad'];
  const safeUrls = JSON.stringify(urls, null, 2);
  const safeKeywords = JSON.stringify(keywords, null, 2);

  return `// Standalone Playwright Daily Career Crawler (generated by Beacon)
// Run: npx playwright install chromium && npx tsx beacon-crawler.ts
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const TARGET_URLS: string[] = ${safeUrls};
const KEYWORDS: string[] = ${safeKeywords};

async function runDailyCrawl() {
  const browser = await chromium.launch({ headless: true });
  const results: Array<{ board: string; title: string; url: string }> = [];

  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    for (const targetUrl of TARGET_URLS) {
      await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 });
      const links = await page.locator('a[href]').evaluateAll((anchors) =>
        anchors.map((a) => ({
          text: (a.textContent || '').trim().replace(/\\s+/g, ' '),
          href: (a as HTMLAnchorElement).href,
        }))
      );

      for (const link of links) {
        const lower = link.text.toLowerCase();
        if (link.text.length >= 6 && KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()))) {
          results.push({ board: targetUrl, title: link.text, url: link.href });
        }
      }
    }
  } finally {
    await browser.close();
  }

  const outPath = \`beacon-digest-\${new Date().toISOString().slice(0, 10)}.json\`;
  await fs.writeFile(outPath, JSON.stringify(results, null, 2));
  console.log(\`Saved \${results.length} matching links to \${outPath}\`);
}

runDailyCrawl().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

export function buildGitHubActionsCronYaml(req: UserRequirements): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(req.reminderTime);
  const hour = match ? Number(match[1]) : 9;
  const minute = match ? Number(match[2]) : 0;

  return `# Daily Beacon Agent Cron Workflow (.github/workflows/beacon-daily.yml)
name: Beacon Daily Opportunity Check

on:
  schedule:
    # Runs daily at ${req.reminderTime} UTC (adjust offset for ${req.reminderTimezone || 'your timezone'})
    - cron: '${minute} ${hour} * * *'
  workflow_dispatch:

jobs:
  crawl-and-digest:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm install playwright tsx
      - run: npx playwright install chromium --with-deps
      - run: npx tsx beacon-crawler.ts
      - uses: actions/upload-artifact@v4
        with:
          name: daily-opportunity-digest
          path: beacon-digest-*.json
`;
}

export function parseCsvInput(raw: string, maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}
