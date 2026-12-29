/** Tests for scripts/helpers/anthropic-client.js */

describe('credentialSource (Workload Identity Federation detection)', () => {
  const FEDERATION_VARS = [
    'ANTHROPIC_FEDERATION_RULE_ID',
    'ANTHROPIC_ORGANIZATION_ID',
    'ANTHROPIC_SERVICE_ACCOUNT_ID',
    'ANTHROPIC_IDENTITY_TOKEN_FILE',
  ];
  const ALL_VARS = [...FEDERATION_VARS, 'ANTHROPIC_IDENTITY_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
  let saved;
  let credentialSource;

  beforeEach(() => {
    saved = {};
    for (const v of ALL_VARS) {
      saved[v] = process.env[v];
      delete process.env[v];
    }
    jest.resetModules();
    ({ credentialSource } = require('../scripts/helpers/anthropic-client'));
  });

  afterEach(() => {
    for (const v of ALL_VARS) {
      if (saved[v] === undefined) delete process.env[v];
      else process.env[v] = saved[v];
    }
  });

  test('reports null when nothing is configured', () => {
    expect(credentialSource()).toBeNull();
  });

  test('detects the full federation quartet', () => {
    FEDERATION_VARS.forEach(v => { process.env[v] = 'x'; });
    expect(credentialSource()).toBe('federation');
  });

  test('accepts an inline identity token in place of a token file', () => {
    FEDERATION_VARS.forEach(v => { process.env[v] = 'x'; });
    delete process.env.ANTHROPIC_IDENTITY_TOKEN_FILE;
    process.env.ANTHROPIC_IDENTITY_TOKEN = 'jwt';
    expect(credentialSource()).toBe('federation');
  });

  test('treats a partial federation set as no credentials', () => {
    // A half-configured workflow must not look usable — the SDK would fall
    // through and fail at call time instead of skipping cleanly.
    process.env.ANTHROPIC_FEDERATION_RULE_ID = 'fdrl_x';
    process.env.ANTHROPIC_ORGANIZATION_ID = 'org';
    expect(credentialSource()).toBeNull();
  });

  test('reports api-key when one is set', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-x';
    expect(credentialSource()).toBe('api-key');
  });

  test('an API key shadows federation, matching SDK credential precedence', () => {
    FEDERATION_VARS.forEach(v => { process.env[v] = 'x'; });
    process.env.ANTHROPIC_API_KEY = 'sk-ant-x';
    expect(credentialSource()).toBe('api-key');
  });
});
