import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as cheerio from 'cheerio';
import { assertSafeExternalUrl } from './urlSafety';

const execFileAsync = promisify(execFile);

export interface ScrapedPageData {
  url: string;
  pageTitle: string;
  description: string;
  jsonLdJobs: Array<{
    title: string;
    company?: string;
    location?: string;
    description?: string;
    url?: string;
    validThrough?: string;
  }>;
  discoveredLinks: Array<{ text: string; url: string }>;
  textExcerpt: string;
  engine: 'cheerio' | 'playwright';
  warnings: string[];
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 4;

async function fetchHtmlSafely(initialUrl: string): Promise<{ finalUrl: string; html: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafeExternalUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'BeaconStudentAgent/1.0 (+career-discovery)',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Redirect response missing location header (${res.status}).`);
        currentUrl = new URL(loc, safeUrl).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Target site responded with HTTP ${res.status}.`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml') && !contentType.includes('text/plain')) {
        throw new Error(`Unsupported content type: ${contentType || 'unknown'}.`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const text = await res.text();
        return { finalUrl: safeUrl.toString(), html: text.slice(0, MAX_RESPONSE_BYTES) };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_RESPONSE_BYTES) {
            reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
        }
      }
      const html = Buffer.concat(chunks).toString('utf8');
      return { finalUrl: safeUrl.toString(), html };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching the career page.');
}

const JOB_LINK_PATTERN = /(intern|job|career|position|opening|role|apply|fellow|grad|coop|co-op|greenhouse|lever|ashby|workday)/i;

function extractJsonLdJobs($: cheerio.CheerioAPI, baseUrl: string) {
  const jobs: ScrapedPageData['jsonLdJobs'] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        const graph = Array.isArray(item?.['@graph']) ? item['@graph'] : [item];
        for (const node of graph) {
          if (node?.['@type'] === 'JobPosting' && node?.title) {
            let link = typeof node.url === 'string' ? node.url : '';
            if (link) {
              try {
                link = new URL(link, baseUrl).toString();
              } catch {
                link = baseUrl;
              }
            }
            const orgName =
              typeof node.hiringOrganization === 'string'
                ? node.hiringOrganization
                : node.hiringOrganization?.name;
            const loc =
              node.jobLocation?.address?.addressLocality ||
              node.jobLocation?.address?.addressRegion ||
              (Array.isArray(node.jobLocation) ? node.jobLocation[0]?.address?.addressLocality : '');
            jobs.push({
              title: String(node.title).slice(0, 180),
              company: orgName ? String(orgName).slice(0, 120) : undefined,
              location: loc ? String(loc).slice(0, 120) : undefined,
              description: node.description ? String(node.description).replace(/<[^>]+>/g, ' ').slice(0, 500) : undefined,
              url: link || baseUrl,
              validThrough: node.validThrough ? String(node.validThrough).slice(0, 30) : undefined,
            });
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return jobs.slice(0, 20);
}

export async function scrapeCareerPage(rawUrl: string): Promise<ScrapedPageData> {
  const { finalUrl, html } = await fetchHtmlSafely(rawUrl);
  const $ = cheerio.load(html);

  // Remove noisy non-content nodes before reading text
  $('script:not([type="application/ld+json"]), style, noscript, svg, iframe').remove();

  const pageTitle = ($('title').first().text() || $('h1').first().text() || finalUrl)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const description = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);

  const jsonLdJobs = extractJsonLdJobs($, finalUrl);

  const seenUrls = new Set<string>();
  const discoveredLinks: Array<{ text: string; url: string }> = [];

  $('a[href]').each((_, el) => {
    if (discoveredLinks.length >= 40) return false;
    const href = ($(el).attr('href') || '').trim();
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!href || text.length < 4 || text.length > 160) return;
    if (!JOB_LINK_PATTERN.test(text) && !JOB_LINK_PATTERN.test(href)) return;

    try {
      const resolved = new URL(href, finalUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
      const key = resolved.toString();
      if (seenUrls.has(key)) return;
      seenUrls.add(key);
      discoveredLinks.push({ text, url: key });
    } catch {
      // Skip invalid hrefs
    }
  });

  $('script[type="application/ld+json"]').remove();
  const textExcerpt = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 10000);

  return {
    url: finalUrl,
    pageTitle,
    description,
    jsonLdJobs,
    discoveredLinks,
    textExcerpt,
    engine: 'cheerio',
    warnings: [],
  };
}

export async function runBrowserAutomationExtract(rawUrl: string): Promise<ScrapedPageData> {
  const safeUrl = await assertSafeExternalUrl(rawUrl);
  const session = `beacon-${Date.now().toString(36)}`;
  const warnings: string[] = [];

  try {
    await execFileAsync(
      'playwright-cli',
      [`-s=${session}`, 'open', '--browser=chromium', safeUrl.toString()],
      { timeout: 22000, maxBuffer: 2 * 1024 * 1024 }
    );

    const { stdout: snapStdout } = await execFileAsync(
      'playwright-cli',
      [`-s=${session}`, 'snapshot', '--depth=6'],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024 }
    );

    const { stdout: titleOut } = await execFileAsync(
      'playwright-cli',
      [`-s=${session}`, 'eval', 'document.title'],
      { timeout: 10000, maxBuffer: 512 * 1024 }
    );

    const { stdout: linksOut } = await execFileAsync(
      'playwright-cli',
      [
        `-s=${session}`,
        'eval',
        `JSON.stringify(Array.from(document.querySelectorAll('a[href]')).slice(0,120).map(a => ({ text: (a.textContent || '').replace(/\\s+/g, ' ').trim(), url: a.href })))`,
      ],
      { timeout: 10000, maxBuffer: 2 * 1024 * 1024 }
    );

    let parsedLinks: Array<{ text: string; url: string }> = [];
    try {
      const jsonMatch = linksOut.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const arr = JSON.parse(jsonMatch[0]);
        if (Array.isArray(arr)) {
          parsedLinks = arr
            .filter(
              (item) =>
                item &&
                typeof item.text === 'string' &&
                typeof item.url === 'string' &&
                item.text.length >= 4 &&
                (JOB_LINK_PATTERN.test(item.text) || JOB_LINK_PATTERN.test(item.url))
            )
            .slice(0, 40);
        }
      }
    } catch {
      warnings.push('Could not parse all rendered anchor links from headless browser.');
    }

    return {
      url: safeUrl.toString(),
      pageTitle: (titleOut || '').replace(/^"|"$/g, '').trim().slice(0, 180) || safeUrl.hostname,
      description: 'Extracted with headless Chromium browser automation.',
      jsonLdJobs: [],
      discoveredLinks: parsedLinks,
      textExcerpt: (snapStdout || '').slice(0, 11000),
      engine: 'playwright',
      warnings,
    };
  } catch (err) {
    warnings.push(
      `Headless browser run fell back to HTML scraper (${err instanceof Error ? err.message.slice(0, 120) : 'unavailable'}).`
    );
    const fallback = await scrapeCareerPage(safeUrl.toString());
    return {
      ...fallback,
      warnings: [...warnings, ...fallback.warnings],
    };
  } finally {
    await execFileAsync('playwright-cli', [`-s=${session}`, 'close'], { timeout: 8000 }).catch(() => {});
  }
}
