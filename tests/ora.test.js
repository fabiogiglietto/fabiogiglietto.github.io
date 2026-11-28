/**
 * Tests for collectors/ora.js — failure handling.
 *
 * Regression guard for the 2026-11-28 incident: a Cloudflare 522 from
 * ora.uniurb.it made collect() return its half-built `results` object with
 * `publications: []`. collect-all.js persists any truthy collector return, so
 * public/data/ora.json was overwritten with 0 records, destroying all 109.
 * Worse, the empty file became the next run's incremental baseline — each
 * later run harvested only the last 7 days, found nothing and republished 0,
 * so the collector could never recover on its own.
 *
 * The contract in scripts/collectors/README.md is `null` on failure, which
 * makes collect-all.js skip the write and keep the last good file.
 */

jest.mock('axios', () => ({ get: jest.fn() }));

const axios = require('axios');
const ora = require('../scripts/collectors/ora');

function httpError(status) {
  const error = new Error(`Request failed with status code ${status}`);
  error.response = { status };
  return error;
}

describe('ORA collector failure handling', () => {
  let logSpy;
  let errorSpy;
  let warnSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  test('returns null when the OAI endpoint answers 522', async () => {
    axios.get.mockRejectedValue(httpError(522));

    await expect(ora.collect()).resolves.toBeNull();
  });

  test('returns null when the OAI request times out', async () => {
    axios.get.mockRejectedValue(new Error('timeout of 30000ms exceeded'));

    await expect(ora.collect()).resolves.toBeNull();
  });

  test('never returns a zero-publication result that collect-all would persist', async () => {
    axios.get.mockRejectedValue(httpError(500));

    const result = await ora.collect();

    // collect-all.js guards the write with `if (oraData)`, so any truthy
    // return is written to public/data/ora.json. A failed harvest must not
    // produce one.
    expect(result).toBeFalsy();
    expect(result?.publications).toBeUndefined();
  });
});
