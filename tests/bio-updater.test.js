/**
 * Tests for the bio: its facts, the checks on a draft, and the update itself.
 * The model is a stub throughout. No network, no key, no billing.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { collectFacts, factsHash, readChecks, _testing: factsTesting } = require('../scripts/helpers/bio-facts');
const { checkBio } = require('../scripts/helpers/bio-checks');
const { updateBio, planUpdate, _testing } = require('../scripts/generators/bio-updater');
const { readProjects } = require('../scripts/helpers/projects');

const { CALL_CONFIG, SCHEMA, buildPrompt, renderHtml } = _testing;
const NOW = new Date('2026-12-29T00:00:00Z');

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('facts', () => {
  const facts = collectFacts(NOW);

  test('ids are unique and every source contributes', () => {
    expect(new Set(facts.map(f => f.id)).size).toBe(facts.length);
    for (const letter of ['U', 'S', 'P', 'R', 'T']) expect(facts.some(f => f.id.startsWith(letter))).toBe(true);
  });

  test('every project on the projects page is there, without its grant number', () => {
    const text = facts.map(f => f.text).join('\n');
    for (const { title } of readProjects()) expect(text).toContain(title);
    expect(facts.filter(f => f.project).map(f => f.text).join()).not.toMatch(/101337923|FISR2020PPS/);
  });

  test('the projects table and contract numbers of the fact sheet are left out', () => {
    const seed = '# T\n\n## Profile\n\nIs **a** prof (Scope ID 11824).\n\n## Competitive research projects (2017)\n\n| a |\n\n## Tools\n\n- One\n- Two';
    expect(factsTesting.seedFacts(seed)).toEqual([
      { id: 'S1', text: 'Profile: Is a prof.' },
      { id: 'S2', text: 'Tools: One' },
      { id: 'S3', text: 'Tools: Two' },
    ]);
  });

  test("only the latest year's courses count", () => {
    const courses = [
      { english_title: 'B', level: 'Master', academic_year: '2026-2027', current: true },
      { english_title: 'A', level: 'Master', academic_year: '2025-2026', current: true },
    ];
    expect(factsTesting.teachingFacts({ courses }).map(f => f.text)).toEqual(['Course taught in 2026-2027: B (Master)']);
    expect(factsTesting.teachingFacts(null)).toEqual([]);
  });
});

describe('when the facts count as changed', () => {
  const base = [{ id: 'S1', text: 'Evaluator until September 2026.' }, { id: 'R1', text: 'Paper. Old wording', fingerprint: 'Paper' }];
  const hash = (facts, now = '2026-08-01', checks = {}) => factsHash(facts, checks, new Date(now));

  test('a new fact, a new check, or an edited one', () => {
    expect(hash([...base, { id: 'P1', text: 'New project' }])).not.toBe(hash(base));
    expect(hash(base, '2026-08-01', { must_mention: [] })).not.toBe(hash(base));
  });

  test('a rewritten note on the same paper does not count', () => {
    expect(hash([base[0], { ...base[1], text: 'Paper. New wording' }])).toBe(hash(base));
  });

  test('a month named in the fact sheet passing does count', () => {
    expect(hash(base, '2026-09-30')).toBe(hash(base));
    expect(hash(base, '2026-10-01')).not.toBe(hash(base));
  });

  test('a project reaching its end date counts', () => {
    const at = now => factsHash(factsTesting.projectFacts([{ title: 'X', status: 'Active', end: '2028-04' }], new Date(now)), {}, new Date(now));
    expect(at('2028-04-30')).toBe(at('2027-01-01'));
    expect(at('2028-05-01')).not.toBe(at('2027-01-01'));
  });
});

// A small world in which one sentence can be changed at a time.
const FACTS = [
  { id: 'S1', text: 'Fabio Giglietto is a professor in Urbino. Reach fell 72%. Covered by Il Resto del Carlino. The 2,300 images.' },
  { id: 'P1', text: 'Project BRIDGE, due to start in 2027', project: { name: 'BRIDGE', live: true, upcoming: true, start: '2027' } },
  { id: 'P2', text: 'Project MINE, since 2017', project: { name: 'MINE', live: true, upcoming: false, start: '2017' } },
];
const CHECKS = { must_mention: [{ what: 'doctorate', words: ['doctorate|PhD', 'Urbino'] }], must_not_contain: [{ text: '11824', why: 'private' }] };
const FILLER = 'He writes about the ways that people share the news on social media and what that means for them. '.repeat(16).trim();
const good = () => [
  { sentences: [{ text: 'Giglietto took his doctorate in Urbino.', facts: ['S1'] }, { text: FILLER, facts: ['S1'] }] },
  { sentences: [{ text: 'He runs MINE.', facts: ['P2'] }] },
  { sentences: [{ text: 'A new project, <em>BRIDGE</em>, starts in 2027.', facts: ['P1'] }] },
];
const problemsWith = change => {
  const bio = good();
  change(bio);
  return checkBio(bio, FACTS, CHECKS).join('\n');
};
const say = (text, facts) => bio => bio[1].sentences.push({ text, facts });

describe('checkBio', () => {
  test('a sound draft passes', () => {
    expect(checkBio(good(), FACTS, CHECKS)).toEqual([]);
  });

  test.each([
    ['no fact named', say('He is good.', []), /No fact is named/],
    ['a fact that does not exist', say('He is good.', ['S9']), /Unknown fact S9/],
    ['a number the fact does not give', say('Reach fell 73%.', ['S1']), /73 is not in the facts/],
    ['a number from a fact that was not named', say('Reach fell 72%.', ['P2']), /72 is not in the facts/],
    ['a name found in no fact', say("Covered by L'Espresso.", ['S1']), /L'Espresso is not in any fact/],
    ['other markup', say('See <a href="x">this</a>.', ['S1']), /Only <em>/],
    ['Liquid', say('See {{ site.x }}.', ['S1']), /Only <em>/],
    ['an "as of" stamp', say('He is there as of August 2026.', ['S1']), /present tense/],
    ['forbidden text', say('Number 11824.', ['S1']), /must not appear: private/],
    ['the sentence that started this', say('Those projects have now concluded.', ['P2']), /there are upcoming ones/],
    ['an unnamed upcoming project', bio => { bio[2].sentences[0].text = 'A new project starts in 2027.'; }, /BRIDGE \(P1\) is upcoming and is not mentioned/],
    ['an upcoming project without its start', bio => { bio[2].sentences[0].text = 'BRIDGE is next.'; }, /say that it starts in 2027/],
    ['a missing required fact', bio => { bio[0].sentences[0].text = 'He took his doctorate.'; }, /Missing: doctorate/],
    ['too few paragraphs', bio => bio.pop(), /2 paragraphs/],
    ['too little text', bio => bio[0].sentences.pop(), /characters/],
  ])('rejects %s', (_, change, expected) => {
    expect(problemsWith(change)).toMatch(expected);
  });

  test.each([
    ['a supported number', say('Reach fell 72%.', ['S1'])],
    ['a number with a thousands separator', say('He read 2300 images.', ['S1'])],
    ['an outlet in the facts', say('Covered by Il Resto del Carlino.', ['S1'])],
    ['curly quotes', say('It is Giglietto’s work.', ['S1'])],
  ])('accepts %s', (_, change) => {
    expect(problemsWith(change)).toBe('');
  });

  test('MINE-FACTS Phase 2 does not pass for MINE-FACTS alone', () => {
    const facts = [...FACTS, { id: 'P3', text: 'MINE-FACTS Phase 2', project: { name: 'MINE-FACTS Phase 2', live: true } }];
    const bio = good();
    bio[1].sentences.push({ text: 'He ran MINE-FACTS.', facts: ['P3'] });
    expect(checkBio(bio, facts, CHECKS).join()).toMatch(/MINE-FACTS Phase 2 \(P3\)/);
  });
});

describe('the hand-kept checks file', () => {
  test('asks only for things the facts can support', () => {
    const facts = collectFacts(NOW).map(f => f.text).join('\n');
    for (const { what, words } of readChecks().must_mention) {
      const missing = words.filter(w => !w.split('|').some(x => facts.toLowerCase().includes(x.toLowerCase())));
      // "led|leader" and the like are wording, not facts, so one hit per entry is enough.
      expect({ what, ok: missing.length < words.length }).toEqual({ what, ok: true });
    }
  });
});

describe('the request', () => {
  test('sets the cost controls and a strict schema', () => {
    expect(CALL_CONFIG.maxTokens).toBeGreaterThanOrEqual(8000);
    expect(CALL_CONFIG.effort).toBe('medium');
    const walk = node => {
      if (node.type === 'object') {
        expect(node.additionalProperties).toBe(false);
        expect(node.required.sort()).toEqual(Object.keys(node.properties).sort());
        Object.values(node.properties).forEach(walk);
      } else if (node.type === 'array') walk(node.items);
    };
    walk(SCHEMA);
  });

  test('gives the date, the published text, the facts and what is required', () => {
    const prompt = buildPrompt({ published: '<p>Old.</p>', facts: FACTS, checks: CHECKS, now: NOW });
    for (const part of ['2026-12-29', '<p>Old.</p>', '[P1] Project BRIDGE', 'BRIDGE (P1), MINE (P2)', 'doctorate or PhD']) {
      expect(prompt).toContain(part);
    }
  });

  test('no project status is written into the code', () => {
    const source = fs.readFileSync(require.resolve('../scripts/generators/bio-updater'), 'utf8');
    for (const p of readProjects()) expect(source).not.toContain(p.title.split(' — ')[0]);
  });

  test('renderHtml keeps <em> and drops everything else', () => {
    const html = renderHtml([{ sentences: [{ text: 'A <em>b</em> & c.' }, { text: '<script>x</script>D.' }] }]);
    expect(html).toBe('<p>A <em>b</em> &amp; c. D.</p>');
  });
});

describe('updateBio', () => {
  let root;
  const bioFile = () => path.join(root, '_includes/generated-about.html');
  const stateFile = () => path.join(root, 'public/data/bio-state.json');
  const state = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  const published = () => fs.readFileSync(bioFile(), 'utf8');
  const answer = (paragraphs, extra = {}) => ({
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: JSON.stringify({ paragraphs, changes: ['x'] }) }],
    ...extra,
  });
  const clientWith = (...answers) => ({ messages: { create: jest.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  }) } });
  const sound = good();
  const unsound = sound.slice(0, 2);
  const run = (client, now = NOW) => updateBio({ root, client, now, facts: FACTS, checks: CHECKS });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bio-'));
    fs.mkdirSync(path.join(root, '_includes'));
    fs.mkdirSync(path.join(root, 'public/data'), { recursive: true });
    fs.writeFileSync(bioFile(), '<p>Published.</p>');
  });
  afterEach(() => {
    delete process.env.GITHUB_ACTIONS;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('publishes a sound draft once, then leaves it alone', async () => {
    const client = clientWith(answer(sound));
    expect(await run(client)).toBe('updated');
    expect(published()).toMatch(/^<p>Giglietto took his doctorate/);
    expect(state().sentences[0].facts[0]).toContain('Giglietto');
    expect(planUpdate({ root, now: NOW, facts: FACTS, checks: CHECKS }).needed).toBe(false);
    expect(await run(client)).toBe('unchanged');
    expect(client.messages.create).toHaveBeenCalledTimes(1);
  });

  test('asks for one correction, in the same conversation', async () => {
    const client = clientWith(answer(unsound), answer(sound));
    expect(await run(client)).toBe('updated');
    const { messages } = client.messages.create.mock.calls[1][0];
    expect(messages[1].content[0].type).toBe('thinking');
    expect(messages[2].content).toMatch(/2 paragraphs/);
  });

  test('keeps the published bio when the correction fails too, and waits a week', async () => {
    const client = clientWith(answer(unsound), answer(unsound), answer(sound));
    expect(await run(client)).toBe('rejected');
    expect(published()).toBe('<p>Published.</p>');
    expect(state().rejected.problems.join()).toMatch(/2 paragraphs/);
    expect(await run(client, new Date('2027-01-04T00:00:00Z'))).toBe('unchanged');
    expect(client.messages.create).toHaveBeenCalledTimes(2);
    expect(state().rejected).toBeDefined();
  });

  test.each([
    ['refusal', () => answer(sound, { stop_reason: 'refusal' })],
    ['hit cap', () => answer(sound, { stop_reason: 'max_tokens' })],
    ['API error', () => Object.assign(new Error('401 secret detail'), { status: 401 })],
  ])('after a %s, keeps the bio and tries again on the next run', async (_, first) => {
    process.env.GITHUB_ACTIONS = 'true';
    const client = clientWith(first(), answer(sound));
    expect(await run(client)).toBe('error');
    expect(published()).toBe('<p>Published.</p>');
    expect(state().error.reason).toMatch(/^(stop_reason \w+|HTTP 401)$/);
    expect(await run(client)).toBe('updated');
    expect(state().error).toBeUndefined();
  });

  test('without credentials nothing is written on a local machine', async () => {
    expect(await run(null)).toBe('error');
    expect(fs.existsSync(stateFile())).toBe(false);
  });
});
