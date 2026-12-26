/**
 * Reads the page behind a web mention, at no API cost.
 *
 * Grounded search sometimes returns links that do not exist (several slugs for
 * one Open article, a snurb.org that is not Axel Bruns's site), and a headline
 * says nothing about who an article mentions. Fetching the page settles both:
 * does it exist, does it name the person, and when does it say it was published.
 *
 * Nothing here estimates a date. A page that states none has none.
 */

const fs = require('fs');
const axios = require('axios');
const cheerio = require('cheerio');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const PAGE_TIMEOUT_MS = 8000;
const PAGE_MAX_BYTES = 5 * 1024 * 1024;
// 'ok' is final. Everything else may be a temporary answer, so ask again.
const PAGE_RETRY_DAYS = 7;
const PAGE_CONCURRENCY = 6;
const SNIPPET_MAX_CHARS = 600;

/**
 * Extract a publication date from a URL path.
 * Many news/blog URLs encode dates like /2025/03/10/headline or /2025-12-12_en
 * Returns 'YYYY-MM-DD' or null.
 */
function extractDateFromUrl(urlString) {
  try {
    const urlPath = new URL(urlString).pathname;

    // Pattern 1: /YYYY/MM/DD/ in path, also without leading zeros (lespresso.it)
    const slashDate = urlPath.match(/\/(\d{4})\/(\d{1,2})\/(\d{1,2})\//);
    if (slashDate) {
      const [, y, m, d] = slashDate;
      const candidate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      if (!isNaN(new Date(candidate).getTime())) return candidate;
    }

    // Pattern 2: YYYY-MM-DD anywhere in path or query (e.g. /news/title-2025-12-12_en)
    const dashDate = urlString.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (dashDate) {
      const [, y, m, d] = dashDate;
      const candidate = `${y}-${m}-${d}`;
      if (!isNaN(new Date(candidate).getTime())) return candidate;
    }

    // Pattern 3: /YYYYMMDD in path (compact format, e.g. /20250115-headline)
    const compactDate = urlPath.match(/\/(\d{4})(\d{2})(\d{2})[^\/\d]/);
    if (compactDate) {
      const [, y, m, d] = compactDate;
      const month = parseInt(m, 10);
      const day = parseInt(d, 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const candidate = `${y}-${m}-${d}`;
        if (!isNaN(new Date(candidate).getTime())) return candidate;
      }
    }

    // Pattern 4: /DD-MM-YYYY/ (dire.it)
    const dayFirst = urlPath.match(/\/(\d{2})-(\d{2})-(\d{4})\//);
    if (dayFirst) {
      const [, d, m, y] = dayFirst;
      const candidate = `${y}-${m}-${d}`;
      if (!isNaN(new Date(candidate).getTime())) return candidate;
    }

    return null;
  } catch (e) {
    return null;
  }
}

// Text an aggregator serves about itself, which is not evidence about anything.
// Google News returns exactly this for an unresolved /rss/articles/ URL.
const AGGREGATOR_BOILERPLATE = [
  /aggregated from sources all over the world by google news/i,
  /comprehensive up-to-date news coverage/i,
];

function isAggregatorBoilerplate(text) {
  return AGGREGATOR_BOILERPLATE.some(pattern => pattern.test(text || ''));
}

/**
 * Pull a page's own summary from its metadata, falling back to its first
 * substantial paragraph.
 * @return {String|null}
 */
function extractSnippetFromHtml(html) {
  const $ = cheerio.load(html);
  const candidates = [
    $('meta[property="og:description"]').attr('content'),
    $('meta[name="description"]').attr('content'),
    $('meta[name="twitter:description"]').attr('content'),
  ];
  for (const candidate of candidates) {
    const text = (candidate || '').replace(/\s+/g, ' ').trim();
    if (text.length >= 40 && !isAggregatorBoilerplate(text)) return text.substring(0, SNIPPET_MAX_CHARS);
  }
  // Paragraph fallback — skip cookie banners and other boilerplate shorter than
  // a real sentence of body copy.
  let best = null;
  $('article p, main p, p').each((_, el) => {
    if (best) return;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text.length >= 80 && !isAggregatorBoilerplate(text)) best = text.substring(0, SNIPPET_MAX_CHARS);
  });
  return best;
}

/**
 * Extract datePublished from a JSON-LD object (handles nested and array structures)
 */
function extractJsonLdDate(jsonLd) {
  if (!jsonLd) return null;
  if (Array.isArray(jsonLd)) {
    for (const item of jsonLd) {
      const date = extractJsonLdDate(item);
      if (date) return date;
    }
    return null;
  }
  if (jsonLd.datePublished) return jsonLd.datePublished;
  if (jsonLd['@graph']) return extractJsonLdDate(jsonLd['@graph']);
  return null;
}

/**
 * Parse various date formats to YYYY-MM-DD
 */
function parseToYMD(dateStr) {
  if (!dateStr) return null;
  try {
    // Handle YYYY-MM-DD directly
    const ymdMatch = dateStr.match(/^(\d{4}-\d{2}-\d{2})/);
    if (ymdMatch) {
      const d = new Date(ymdMatch[1]);
      if (!isNaN(d.getTime())) return ymdMatch[1];
    }
    // Try general parsing
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
    return null;
  } catch (e) {
    return null;
  }
}

/**
 * The publication date a page states about itself, or null.
 * Deliberately ignores article:modified_time and the Last-Modified header
 * (when the server last touched the file, not when the article came out), and a
 * page showing several different <time> values, where the first one is often a
 * sidebar item's.
 * @return {{date: string, confidence: string, source: string}|null}
 */
function extractDateFromHtml(html) {
  const $ = cheerio.load(html);

  const ogDate = parseToYMD($('meta[property="article:published_time"]').attr('content'));
  if (ogDate) return { date: ogDate, confidence: 'high', source: 'og-meta' };

  for (const el of $('script[type="application/ld+json"]').toArray()) {
    try {
      const date = parseToYMD(extractJsonLdDate(JSON.parse($(el).html())));
      if (date) return { date, confidence: 'high', source: 'jsonld' };
    } catch {
      // Skip malformed JSON-LD
    }
  }

  for (const name of ['DC.date.issued', 'dc.date.issued', 'date', 'pubdate', 'publish-date']) {
    const date = parseToYMD($(`meta[name="${name}"]`).attr('content'));
    if (date) return { date, confidence: 'medium', source: 'meta-tag' };
  }

  const times = new Set($('time[datetime]').toArray()
    .map(el => parseToYMD($(el).attr('datetime')))
    .filter(Boolean));
  if (times.size === 1) return { date: [...times][0], confidence: 'medium', source: 'time-element' };

  return null;
}

/** Whether the page names the person, anywhere in its text or metadata. */
function pageNames(html, name) {
  const $ = cheerio.load(html);
  const flat = text => text.replace(/&nbsp;|&#160;|\s+/gi, ' ').toLowerCase();
  const needle = flat(name);
  return flat($.root().text()).includes(needle) || flat(html).includes(needle);
}

function isHomePage(url) {
  try {
    const { pathname, search } = new URL(url);
    return pathname.replace(/\/+$/, '') === '' && !search;
  } catch {
    return false;
  }
}

/**
 * Fetch one article and report what it is.
 * status: 'ok' (names the person), 'no-name', 'gone' (no such page or site),
 * or 'unreachable' (blocked, timed out: says nothing about the article).
 */
async function checkPage(url, name) {
  const checkedAt = new Date().toISOString();
  try {
    const response = await axios.get(url, {
      timeout: PAGE_TIMEOUT_MS,
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'it,en;q=0.8' },
      maxRedirects: 5,
      maxContentLength: PAGE_MAX_BYTES,
      responseType: 'text'
    });
    const finalUrl = response.request?.res?.responseUrl || url;
    // Many sites answer a made-up address by redirecting to their front page.
    if (isHomePage(finalUrl) && !isHomePage(url)) return { status: 'gone', checkedAt };

    const html = String(response.data || '');
    if (!pageNames(html, name)) return { status: 'no-name', checkedAt };
    const $ = cheerio.load(html);
    const title = ($('meta[property="og:title"]').attr('content') || $('title').first().text() || '')
      .replace(/\s+/g, ' ').trim();
    const stated = extractDateFromHtml(html);
    return {
      status: 'ok',
      checkedAt,
      title: title || null,
      snippet: extractSnippetFromHtml(html),
      date: stated?.date || null,
      dateSource: stated?.source || null,
      dateConfidence: stated?.confidence || null
    };
  } catch (error) {
    const status = error.response?.status;
    const gone = status === 404 || status === 410 || error.code === 'ENOTFOUND';
    return { status: gone ? 'gone' : 'unreachable', checkedAt };
  }
}

function isPageCheckFresh(entry, now = Date.now()) {
  if (!entry?.status) return false;
  if (entry.status === 'ok') return true;
  const ageDays = (now - Date.parse(entry.checkedAt)) / 864e5;
  return ageDays >= 0 && ageDays < PAGE_RETRY_DAYS;
}

function loadPageCache(cachePath) {
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Check every URL not already answered in `cache`, a few at a time, and record
 * the answers in it.
 * @return {Promise<number>} how many pages were fetched
 */
async function checkPages(urls, name, cache) {
  const queue = [...new Set(urls)].filter(url => !isPageCheckFresh(cache[url]));
  const total = queue.length;
  await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, async () => {
    while (queue.length > 0) {
      const url = queue.shift();
      cache[url] = await checkPage(url, name);
      if (cache[url].status !== 'ok') console.log(`  Page check: ${cache[url].status} ${url}`);
    }
  }));
  return total;
}

module.exports = {
  checkPage,
  checkPages,
  loadPageCache,
  isPageCheckFresh,
  isHomePage,
  extractDateFromHtml,
  extractDateFromUrl,
  extractJsonLdDate,
  extractSnippetFromHtml,
  isAggregatorBoilerplate,
  parseToYMD,
  PAGE_RETRY_DAYS
};
