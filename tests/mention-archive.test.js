/**
 * Tests for publishing web mentions from the archive: articles stay once
 * confirmed, copies merge, dates are never guessed, and links that lead nowhere
 * are not published.
 */

jest.mock('axios', () => ({ get: jest.fn(), head: jest.fn() }));
const axios = require('axios');
const { _testing } = require('../scripts/collectors/websearch');
const { checkPage, checkPages, isPageCheckFresh, PAGE_RETRY_DAYS } = require('../scripts/helpers/article-page');
const { addToArchive, isNewsArticle, trustedDate, selectPublishedMentions, paperTitleQueries, parseBingNews, fetchBingNews } = _testing;

const daysAgo = d => new Date(Date.now() - d * 864e5).toISOString().split('T')[0];
const DAY = daysAgo(30);
const datedPath = DAY.replace(/-/g, '/');
const mention = extra => ({
  title: 'Meno contenuti politici nei feed', url: `https://www.outlet.it/${datedPath}/meno-contenuti/`,
  source: 'outlet.it', personMatch: 'confirmed', searchEngine: 'gemini', date: null, ...extra
});
const googleNews = extra => mention({
  title: 'Meno contenuti politici nei feed - Outlet', url: 'https://news.google.com/rss/articles/AAA?oc=5',
  source: 'Outlet', searchEngine: 'google-news-rss', date: DAY, ...extra
});

const ok = m => ({ [m.url]: { status: 'ok' } });

describe('selectPublishedMentions', () => {
  test('keeps an archived article that no recent search returned', () => {
    const out = selectPublishedMentions([mention({ collectedAt: 'x', collectionRun: 'y' })], ok(mention()));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ date: DAY, dateSource: 'url-path' });
    expect(out[0]).not.toHaveProperty('collectedAt');
  });

  test('merges copies, linking to the page that was read and dating it from the feed', () => {
    const direct = mention({ url: 'https://www.outlet.it/art/meno-contenuti-AGR9', date: '2025-05-18', dateSource: 'gemini-page-estimate' });
    const out = selectPublishedMentions([direct, googleNews()], { [direct.url]: { status: 'ok' } });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ url: direct.url, date: DAY, dateSource: 'rss-pubdate' });
  });

  test('does not publish a grounded-search link that could not be read', () => {
    expect(selectPublishedMentions([mention()], { [mention().url]: { status: 'unreachable' } })).toEqual([]);
    expect(selectPublishedMentions([mention()], {})).toEqual([]);

    const out = selectPublishedMentions([mention(), googleNews()], { [mention().url]: { status: 'unreachable' } });
    expect(out.map(m => m.url)).toEqual([googleNews().url]);
  });

  test('of several addresses for one article, publishes the one that exists', () => {
    const real = mention({ url: `https://www.outlet.it/${datedPath}/real/` });
    const invented = mention({ url: `https://www.outlet.it/${datedPath}/invented/` });
    const out = selectPublishedMentions([invented, real], { [invented.url]: { status: 'gone' }, [real.url]: { status: 'ok' } });
    expect(out.map(m => m.url)).toEqual([real.url]);
  });

  test('drops pages that do not name the person, unconfirmed matches and undated items', () => {
    const undated = mention({ url: 'https://www.outlet.it/a', title: 'Undated', date: DAY, dateSource: 'http-header' });
    expect(selectPublishedMentions([mention()], { [mention().url]: { status: 'no-name' } })).toEqual([]);
    expect(selectPublishedMentions([mention({ personMatch: 'uncertain' })], ok(mention()))).toEqual([]);
    expect(selectPublishedMentions([undated], ok(undated))).toEqual([]);
  });

  test('replaces a bare domain title with the page title, or drops the item', () => {
    const bare = mention({ title: 'outlet.it' });
    expect(selectPublishedMentions([bare], { [bare.url]: { status: 'ok', title: 'Real headline' } })[0].title).toBe('Real headline');
    expect(selectPublishedMentions([bare], ok(bare))).toEqual([]);
  });

  test('leaves out headlines the owner asked to hide, from any address', () => {
    const title = "La schedatura dei docenti, l'antifascismo e il tarlo della scuola del '68";
    const direct = mention({ title: 'serenoregis.org' });
    expect(selectPublishedMentions([googleNews({ title: `${title} - Centro Studi Sereno Regis` })], {})).toEqual([]);
    expect(selectPublishedMentions([direct], { [direct.url]: { status: 'ok', title } })).toEqual([]);
  });

  test('sorts newest first and respects the limit', () => {
    const older = mention({ title: 'Older story entirely', url: 'https://b.it/x', searchEngine: 'crossref-events', date: daysAgo(90) });
    const cache = { ...ok(older), ...ok(mention()) };
    expect(selectPublishedMentions([older, mention()], cache).map(m => m.date)).toEqual([DAY, daysAgo(90)]);
    expect(selectPublishedMentions([older, mention()], cache, 1)).toHaveLength(1);
  });
});

describe('trustedDate', () => {
  test('ignores model estimates, Last-Modified and unexplained dates', () => {
    for (const dateSource of ['gemini-page-estimate', 'http-header', undefined]) {
      expect(trustedDate(mention({ url: 'https://outlet.it/a', date: DAY, dateSource }))).toBeNull();
    }
  });

  test('prefers the date the page states to the one in its address', () => {
    const page = { date: daysAgo(31), dateSource: 'og-meta', dateConfidence: 'high' };
    expect(trustedDate(mention(), page)).toMatchObject({ date: daysAgo(31), source: 'og-meta' });
  });
});

describe('isNewsArticle', () => {
  test.each([
    ['conference programme', 'https://ica26.org/ICA26_program.pdf', 'Communication and Inequalities'],
    ['conference title elsewhere', 'https://example.org/x', '#SMSociety 2026 Conference Programme'],
    ['podcast listing', 'https://podcasts.apple.com/us/podcast/research-radio/id1', 'Research Radio'],
    ['paper repository', 'https://osf.io/r298q/', 'A Pretty Blunt Approach'],
    ['home page', 'https://www.ilrestodelcarlino.it', 'Indagine urbinate'],
    ['outlet topic page', 'https://www.ilrestodelcarlino.it/organization/meta', 'Tutte le ultime notizie'],
    ['course page', 'https://www.uniurb.it/syllabi/267958', 'Generative AI and the media'],
    ['no address at all', 'No specific article URL found', 'PROMPT Initiative']
  ])('rejects a %s', (_name, url, title) => {
    expect(isNewsArticle(mention({ url, title }))).toBe(false);
  });

  test('accepts press articles and university news', () => {
    expect(isNewsArticle(mention())).toBe(true);
    expect(isNewsArticle(mention({ url: 'https://www.uniurb.it/news/48577' }))).toBe(true);
    expect(isNewsArticle(googleNews())).toBe(true);
  });
});

describe('addToArchive', () => {
  test('never drops entries, and skips addresses and Google News items it has', () => {
    const archive = [mention(), googleNews()];
    expect(addToArchive(archive, [mention(), googleNews({ url: 'https://news.google.com/rss/articles/BBB' })])).toEqual(archive);
  });

  test('keeps the same article at a new address, since the first may not exist', () => {
    const out = addToArchive([mention()], [mention({ url: 'https://www.outlet.it/other/' })], new Date('2026-12-26T10:00:00Z'));
    expect(out).toHaveLength(2);
    expect(out[0].collectionRun).toBe('2026-12-26');
  });
});

describe('checkPage', () => {
  const url = 'https://outlet.it/a';
  const NAME = 'Fabio Giglietto';
  beforeEach(() => axios.get.mockReset());
  const respond = (data, responseUrl = url) => axios.get.mockResolvedValue({ data, request: { res: { responseUrl } } });

  test('confirms a page that names the person, across markup and entities', async () => {
    respond('<title>T</title><p>Il professor <b>Fabio</b>&nbsp;Giglietto spiega</p>');
    expect(await checkPage(url, NAME)).toMatchObject({ status: 'ok', title: 'T', date: null });
  });

  test('rejects a page that does not name the person', async () => {
    respond('<p>Fabio Giglio, ematologo</p>');
    expect((await checkPage(url, NAME)).status).toBe('no-name');
  });

  test('treats a redirect to the front page, a 404 and an unknown site as gone', async () => {
    respond(`<p>${NAME}</p>`, 'https://outlet.it/');
    expect((await checkPage(url, NAME)).status).toBe('gone');
    axios.get.mockRejectedValue({ response: { status: 404 } });
    expect((await checkPage(url, NAME)).status).toBe('gone');
    axios.get.mockRejectedValue({ code: 'ENOTFOUND' });
    expect((await checkPage(url, NAME)).status).toBe('gone');
  });

  test('a block or a timeout says nothing about the article', async () => {
    axios.get.mockRejectedValue({ response: { status: 403 } });
    expect((await checkPage(url, NAME)).status).toBe('unreachable');
  });

  test('reads each page once, and asks again only about failures, after the wait', async () => {
    respond(`<p>${NAME}</p>`);
    const cache = {};
    expect(await checkPages([url, url], NAME, cache)).toBe(1);
    expect(await checkPages([url], NAME, cache)).toBe(0);
    expect(isPageCheckFresh({ status: 'gone', checkedAt: daysAgo(PAGE_RETRY_DAYS - 2) })).toBe(true);
    expect(isPageCheckFresh({ status: 'gone', checkedAt: daysAgo(PAGE_RETRY_DAYS + 1) })).toBe(false);
  });
});

describe('Bing News', () => {
  test('makes no request while it is switched off', async () => {
    axios.get.mockReset();
    expect(await fetchBingNews(false)).toEqual([]);
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('searches distinctive paper titles as phrases, without subtitles', () => {
    expect(paperTitleQueries([
      { title: 'Viralità', date_published: '2026-02-01' },
      { title: '"A Pretty Blunt Approach": Meta\'s Policy', date_published: '2025-12-30' },
      { title: 'Media &amp; politics in {AI} times', date_published: '2026-01-01' }
    ])).toEqual(['"Media & politics in AI times"', '"A Pretty Blunt Approach"']);
  });

  test('unwraps the article address and reads the outlet and date', () => {
    const link = 'http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.bergamonews.it%2f2026%2fa%2f&amp;mkt=it-it';
    const xml = `<rss xmlns:News="x"><channel><title>feed</title><item><title>L&#236; e l&amp;agrave;</title><link>${link}</link>` +
      '<description>Sommario</description><pubDate>Tue, 22 Dec 2026 22:18:00 GMT</pubDate><News:Source>BergamoNews</News:Source></item>' +
      '<item><title>No link</title><link>broken</link></item></channel></rss>';
    expect(parseBingNews(xml)).toEqual([{
      title: 'Lì e l&agrave;', url: 'https://www.bergamonews.it/2026/a/', snippet: 'Sommario', date: '2026-12-22', source: 'BergamoNews'
    }]);
  });

  test('a cut headline is replaced by the full one from the page', () => {
    const cut = mention({ title: 'Meno contenuti ...', searchEngine: 'bing-news-rss' });
    expect(selectPublishedMentions([cut], { [cut.url]: { status: 'ok', title: 'Meno contenuti politici' } })[0].title).toBe('Meno contenuti politici');
  });
});
