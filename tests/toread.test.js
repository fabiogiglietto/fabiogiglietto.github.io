/**
 * Tests for toread.js
 *
 * Covers the "added" date: it must be the day the paper entered the reading
 * list (`_discovery_date`), never the journal's publication date.
 */

const mockFeed = { version: 'https://jsonfeed.org/version/1.1', items: [] };

// Mock `https` so collect() reads the feed above without a network call.
jest.mock('https', () => ({
  get: jest.fn((url, callback) => {
    callback({
      on: (event, handler) => {
        if (event === 'data') handler(JSON.stringify(mockFeed));
        if (event === 'end') handler();
      }
    });
    return { on: () => {} };
  })
}));

const toread = require('../scripts/collectors/toread');

const item = (key, published, added) => ({
  id: `bibtex:${key}`,
  title: key,
  date_published: published,
  ...(added ? { _discovery_date: added } : {})
});

const collectPapers = async (items) => {
  mockFeed.items = items;
  return (await toread.collect()).papers;
};

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('toread dateAdded', () => {
  test('uses the discovery date and keeps the year from the publication date', async () => {
    const [paper] = await collectPapers([
      item('Fenis2027-sv', '2027-01-01T12:00:00Z', '2026-11-24T08:00:00.123456Z')
    ]);

    expect(paper.dateAdded).toBe('2026-11-24T08:00:00.123456Z');
    expect(paper.year).toBe(2027);
  });

  test('is null, not the publication date, when the discovery date is missing or invalid', async () => {
    const papers = await collectPapers([
      item('Missing', '2027-01-01T12:00:00Z'),
      item('Invalid', '2027-01-01T12:00:00Z', 'not a date')
    ]);

    expect(papers.map((p) => p.dateAdded)).toEqual([null, null]);
  });

  test('sorts by date added, keeps feed order for ties and puts undated papers last', async () => {
    const batch = '2026-09-26T08:39:00Z';
    const papers = await collectPapers([
      item('Undated', '2027-01-01T12:00:00Z'),
      item('BatchFirst', '1950-06-01T12:00:00Z', batch),
      item('BatchSecond', '1990-06-01T12:00:00Z', batch),
      item('Newest', null, '2026-12-22T12:15:36.230605Z')
    ]);

    expect(papers.map((p) => p.title)).toEqual(['Newest', 'BatchFirst', 'BatchSecond', 'Undated']);
  });
});
