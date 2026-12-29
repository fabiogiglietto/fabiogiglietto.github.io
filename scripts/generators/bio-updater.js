/**
 * Keeps the published bio (_includes/generated-about.html) in step with its facts.
 *
 * Nothing happens until a fact changes (helpers/bio-facts.js). Then Claude gets
 * the published text and the current facts, changes what is out of date, and
 * names the facts behind every sentence. helpers/bio-checks.js checks the result.
 * A draft that fails gets one correction; if that fails too, the published bio
 * stays and the site health check reports it.
 */

const fs = require('fs');
const path = require('path');
const sanitizeHtml = require('sanitize-html');
const { getAnthropicClient, credentialSource, MODELS } = require('../helpers/anthropic-client');
const { collectFacts, factsHash, readChecks } = require('../helpers/bio-facts');
const { checkBio, MIN_CHARS, MAX_CHARS } = require('../helpers/bio-checks');

const ROOT = path.join(__dirname, '../..');
const BIO_FILE = '_includes/generated-about.html';
const STATE_FILE = 'public/data/bio-state.json';

// Opus 5.6 always thinks, and thinking is billed as output and counts against
// maxTokens, so both must be set on every call.
const CALL_CONFIG = { maxTokens: 16000, effort: 'medium' };
// The same facts are not paid for again until this long after a rejected draft.
const RETRY_REJECTED_AFTER_DAYS = 7;

const SCHEMA = {
  type: 'object',
  properties: {
    paragraphs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sentences: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'One sentence. <em> is the only markup allowed.' },
                facts: { type: 'array', items: { type: 'string' }, description: 'Ids of the facts it relies on, such as S1 or P4.' },
              },
              required: ['text', 'facts'],
              additionalProperties: false,
            },
          },
        },
        required: ['sentences'],
        additionalProperties: false,
      },
    },
    changes: { type: 'array', items: { type: 'string' }, description: 'Each change to the published text and why, in one line. Empty if none.' },
  },
  required: ['paragraphs', 'changes'],
  additionalProperties: false,
};

function buildPrompt({ published, facts, checks, now }) {
  const live = facts.filter(f => f.project?.live).map(f => `${f.project.name} (${f.id})`);
  return `Today is ${now.toISOString().slice(0, 10)}. Update the biography on Fabio Giglietto's academic website so that it agrees with the facts below.

Work from the published text. Keep every sentence that is still right word for word. Change, add or remove only what the facts require: something out of date, something required that is missing, or a statement no fact supports. If nothing needs changing, return the text as it is.

Return the whole biography, and with each sentence the ids of the facts it relies on.

Facts
- They are the only source. A sentence that no fact supports has to go, even if it is in the published text.
- P facts decide which projects exist, their status and his role. Where an S fact differs on a project, the P fact is right.
- Describe finished roles, projects and appointments in the past tense, judging by today's date, and projects that have not started as upcoming, with the year they start.
- What a paper shows comes from its R fact, no stronger than stated there. An S fact that lists press coverage supports only that those outlets covered the work.
- Never name the call, topic or programme he evaluates for the European Education and Culture Executive Agency, and never print contract or grant numbers.
- The dates in "as of" phrases say when a fact was checked. Leave them out of the text.

Text
- Third person, professional and easy to read, in 3 to 5 paragraphs of plain sentences, ${MIN_CHARS} to ${MAX_CHARS} characters in all. A new fact usually needs a clause or a sentence.
- Write numbers as figures when they come from a fact.

It must mention
- each project under way or upcoming, by this exact name: ${live.join(', ') || 'none'}
${(checks.must_mention || []).map(c => `- ${c.what} (in one sentence: ${c.words.map(w => w.replace(/\|/g, ' or ')).join('; ')})`).join('\n')}

<facts>
${facts.map(f => `[${f.id}] ${f.text}`).join('\n')}
</facts>

<published>
${published}
</published>`;
}

function renderHtml(paragraphs) {
  return paragraphs
    .map(p => `<p>${sanitizeHtml(p.sentences.map(s => s.text.trim()).join(' '), { allowedTags: ['em'], allowedAttributes: {} })}</p>`)
    .join('');
}

function readState(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, STATE_FILE), 'utf8'));
  } catch {
    return {};
  }
}

/** What there is to do now. Reads only local files, so it needs no credentials. */
function planUpdate({ root = ROOT, now = new Date(), facts = collectFacts(now), checks = readChecks() } = {}) {
  const hash = factsHash(facts, checks, now);
  const state = readState(root);
  let reason = 'the facts have changed';
  let needed = true;
  if (state.factsHash === hash) {
    needed = false;
    reason = 'no fact has changed';
  } else if (state.rejected?.factsHash === hash &&
             now - new Date(state.rejected.at) < RETRY_REJECTED_AFTER_DAYS * 86400000) {
    needed = false;
    reason = `the last draft for these facts was rejected on ${state.rejected.at.slice(0, 10)}`;
  }
  return { needed, reason, facts, checks, hash, state };
}

/** One request. Throws unless a complete answer came back. */
async function ask(client, messages) {
  const response = await client.messages.create({
    model: MODELS.BIO,
    max_tokens: CALL_CONFIG.maxTokens,
    output_config: { effort: CALL_CONFIG.effort, format: { type: 'json_schema', schema: SCHEMA } },
    messages,
  });
  const usage = response.usage || {};
  console.log(`  [cost] ${usage.input_tokens || 0} input, ${usage.output_tokens || 0} output (thinking included)`);
  // A refusal, a hit cap and a schema failure all arrive as HTTP 200.
  if (response.stop_reason !== 'end_turn') throw new Error(`stop_reason ${response.stop_reason}`);
  return { content: response.content, draft: JSON.parse(response.content.find(b => b.type === 'text').text) };
}

/**
 * @return {'unchanged'|'updated'|'rejected'|'error'}
 */
async function updateBio({ root = ROOT, now = new Date(), client = getAnthropicClient(), ...given } = {}) {
  const bioPath = path.join(root, BIO_FILE);
  const save = state => fs.writeFileSync(path.join(root, STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
  let state = readState(root);

  try {
    const plan = planUpdate({ root, now, ...given });
    state = plan.state;
    if (!plan.needed) {
      // The facts went back to what the bio already says, so an earlier failure is moot.
      if (state.factsHash === plan.hash && (state.error || state.rejected)) {
        save({ ...state, error: undefined, rejected: undefined });
      }
      console.log(`Bio left as it is: ${plan.reason}`);
      return 'unchanged';
    }
    if (!client) throw new Error('no Anthropic credentials');

    console.log(`Updating the bio with ${MODELS.BIO}: ${plan.reason} (credentials: ${credentialSource()})`);
    const { facts, checks } = plan;
    const published = fs.readFileSync(bioPath, 'utf8');
    const messages = [{ role: 'user', content: buildPrompt({ published, facts, checks, now }) }];

    const first = await ask(client, messages);
    let draft = first.draft;
    let problems = checkBio(draft.paragraphs, facts, checks);
    if (problems.length) {
      console.warn(`The draft failed ${problems.length} check(s), asking for a correction:\n  ${problems.join('\n  ')}`);
      messages.push(
        { role: 'assistant', content: first.content },
        { role: 'user', content: `Correct these problems and return the whole biography again:\n- ${problems.join('\n- ')}` },
      );
      ({ draft } = await ask(client, messages));
      problems = checkBio(draft.paragraphs, facts, checks);
    }

    if (problems.length) {
      console.warn(`::warning title=Bio::draft rejected, the published bio stays:\n  ${problems.join('\n  ')}`);
      save({ ...state, error: undefined, rejected: { factsHash: plan.hash, at: now.toISOString(), problems } });
      return 'rejected';
    }

    fs.writeFileSync(bioPath, renderHtml(draft.paragraphs));
    save({
      factsHash: plan.hash,
      updatedAt: now.toISOString(),
      model: MODELS.BIO,
      changes: draft.changes,
      // Which facts each sentence rests on, spelled out: ids move when facts do.
      sentences: draft.paragraphs.flatMap(p => p.sentences).map(s => ({
        text: s.text,
        facts: s.facts.map(id => facts.find(f => f.id === id).text.slice(0, 120)),
      })),
    });
    console.log(`Bio updated:\n  ${draft.changes.join('\n  ') || 'no change to the text'}`);
    return 'updated';
  } catch (error) {
    // Not the draft's fault, so the next run tries again.
    console.warn(`::warning title=Bio::not updated: ${error.message}`);
    if (process.env.GITHUB_ACTIONS === 'true') {
      save({ ...state, error: { since: state.error?.since || now.toISOString(), reason: error.status ? `HTTP ${error.status}` : error.message.slice(0, 200) } });
    }
    return 'error';
  }
}

module.exports = { updateBio, planUpdate, _testing: { buildPrompt, renderHtml, CALL_CONFIG, SCHEMA } };
