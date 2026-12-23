import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chatWithCareerAgent,
  extractOpportunitiesFromScrapedPage,
  isRateLimitError,
  isTransientAiError,
  searchOpportunitiesWithGemini,
} from './server/agent';
import { runBrowserAutomationExtract, scrapeCareerPage } from './server/scraper';
import type { ChatMessage, UserRequirements } from './src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

function sanitizeRequirements(raw: unknown): UserRequirements {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const asStringList = (val: unknown, max: number): string[] =>
    Array.isArray(val)
      ? val.map((x) => String(x ?? '').trim().slice(0, 120)).filter(Boolean).slice(0, max)
      : [];

  return {
    roles: asStringList(input.roles, 20),
    skills: asStringList(input.skills, 30),
    excludedKeywords: asStringList(input.excludedKeywords, 20),
    opportunityTypes: asStringList(input.opportunityTypes, 5) as UserRequirements['opportunityTypes'],
    workModes: asStringList(input.workModes, 4) as UserRequirements['workModes'],
    locations: asStringList(input.locations, 15),
    graduationYear: String(input.graduationYear ?? '').trim().slice(0, 20),
    major: String(input.major ?? '').trim().slice(0, 120),
    minStipend: String(input.minStipend ?? '').trim().slice(0, 60),
    watchUrls: asStringList(input.watchUrls, 15),
    reminderEnabled: Boolean(input.reminderEnabled),
    reminderTime: String(input.reminderTime ?? '09:00').trim().slice(0, 10),
    reminderTimezone: String(input.reminderTimezone ?? 'UTC').trim().slice(0, 80),
    activeChannels: asStringList(input.activeChannels, 3) as UserRequirements['activeChannels'],
    browserNotifications: Boolean(input.browserNotifications),
    lastCheckedAt: String(input.lastCheckedAt ?? '').trim().slice(0, 40),
  };
}

function sanitizeMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  for (const item of raw.slice(-12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const role = obj.role === 'assistant' ? 'assistant' : obj.role === 'user' ? 'user' : null;
    const text = String(obj.text ?? '').trim().slice(0, 2000);
    if (!role || !text) continue;
    out.push({
      id: String(obj.id ?? `msg-${Date.now()}`).slice(0, 80),
      role,
      text,
      createdAt: String(obj.createdAt ?? new Date().toISOString()).slice(0, 40),
    });
  }
  return out;
}

function sanitizeSavedSummary(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 8)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      title: String(item.title ?? '').trim().slice(0, 160),
      company: String(item.company ?? '').trim().slice(0, 120),
      status: String(item.status ?? 'saved').trim().slice(0, 30),
      deadline: String(item.deadline ?? 'Rolling').trim().slice(0, 40),
    }))
    .filter((item) => item.title && item.company);
}

function sendError(res: Response, err: unknown, fallbackStatus = 500) {
  if (isRateLimitError(err)) {
    res.status(429).json({
      error:
        'Your Gemini API key reached its current rate or quota limit (429). Wait a moment and retry, or select a billing-enabled API key in Settings > Secrets to increase your quota.',
    });
    return;
  }
  if (isTransientAiError(err)) {
    res.status(503).json({
      error:
        'The AI service is temporarily experiencing high demand. Please wait a few seconds and try again.',
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  const statusFromErr =
    err && typeof err === 'object' && 'statusCode' in err && typeof err.statusCode === 'number'
      ? err.statusCode
      : err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
      ? err.status
      : fallbackStatus;
  const status = statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : fallbackStatus;
  res.status(status).json({ error: message });
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.post('/api/agent/search', async (req: Request, res: Response) => {
  try {
    const requirements = sanitizeRequirements(req.body?.requirements);
    const customQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 240) : '';
    const result = await searchOpportunitiesWithGemini(requirements, customQuery);
    res.json({
      ...result,
      searchedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendError(res, err, 502);
  }
});

app.post('/api/agent/crawl', async (req: Request, res: Response) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a career page URL to crawl.' });
      return;
    }
    const requirements = sanitizeRequirements(req.body?.requirements);
    const page = await scrapeCareerPage(rawUrl);
    const warnings = [...page.warnings];
    const extracted = await extractOpportunitiesFromScrapedPage(page, requirements, 'crawl');
    if (extracted.warning) {
      warnings.push(extracted.warning);
    }

    res.json({
      url: page.url,
      pageTitle: page.pageTitle,
      description: page.description,
      jsonLdJobsCount: page.jsonLdJobs.length,
      discoveredLinks: page.discoveredLinks,
      opportunities: extracted.opportunities,
      engine: page.engine,
      warnings,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendError(res, err, 400);
  }
});

app.post('/api/agent/automate', async (req: Request, res: Response) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a target URL for headless browser extraction.' });
      return;
    }
    const requirements = sanitizeRequirements(req.body?.requirements);
    const page = await runBrowserAutomationExtract(rawUrl);
    const warnings = [...page.warnings];
    const extracted = await extractOpportunitiesFromScrapedPage(page, requirements, 'browser');
    if (extracted.warning) {
      warnings.push(extracted.warning);
    }

    res.json({
      url: page.url,
      pageTitle: page.pageTitle,
      description: page.description,
      jsonLdJobsCount: page.jsonLdJobs.length,
      discoveredLinks: page.discoveredLinks,
      opportunities: extracted.opportunities,
      engine: page.engine,
      warnings,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    sendError(res, err, 400);
  }
});

app.post('/api/agent/chat', async (req: Request, res: Response) => {
  try {
    const messages = sanitizeMessages(req.body?.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'Please enter a question for the career assistant.' });
      return;
    }
    const requirements = sanitizeRequirements(req.body?.requirements);
    const savedSummary = sanitizeSavedSummary(req.body?.savedSummary);
    const result = await chatWithCareerAgent(messages, requirements, savedSummary);
    res.json(result);
  } catch (err) {
    sendError(res, err, 502);
  }
});

async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Beacon server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Beacon server:', err);
  process.exit(1);
});
