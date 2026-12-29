/**
 * Checks a drafted bio in code before it is published. Each problem is a plain
 * sentence: it goes back to the model for its one correction, and to the logs.
 *
 * A pass means the sentences name real facts, use only numbers and names found
 * there, and leave out nothing required. It does not prove a paraphrase right.
 */

const MIN_CHARS = 1500;
const MAX_CHARS = 4200;
const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)';

const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straighten = s => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const plain = s => straighten(s.replace(/<[^>]*>/g, ''));

/** Case-insensitive and not inside a longer word; "a|b" means either. */
function contains(text, words) {
  return words.split('|').some(w =>
    new RegExp(`(?<![\\p{L}\\d])${escapeRegExp(straighten(w))}(?![\\p{L}\\d])`, 'iu').test(text));
}

function numbersIn(text) {
  return new Set((text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) || []));
}

/** Capitalised words, except where a sentence starts: people, places, outlets, projects. */
function namesIn(text) {
  return plain(text).split(/(?<=[.!?]["']?)\s+/).flatMap(sentence =>
    (sentence.match(/[\p{L}\d]+(?:'[\p{L}]+)*/gu) || []).slice(1))
    .filter(w => /^\p{Lu}/u.test(w))
    .map(w => w.replace(/'s$/i, ''));
}

/**
 * @param {Array} paragraphs [{ sentences: [{ text, facts: [ids] }] }]
 * @return {String[]} problems, empty when the draft may be published
 */
function checkBio(paragraphs, facts, checks) {
  const problems = [];
  const sentences = paragraphs.flatMap(p => p.sentences);
  const byId = new Map(facts.map(f => [f.id, f]));
  const allFacts = straighten(facts.map(f => f.text).join('\n'));
  const bio = sentences.map(s => plain(s.text)).join(' ');

  if (paragraphs.length < 3 || paragraphs.length > 5) {
    problems.push(`The bio has ${paragraphs.length} paragraphs; it needs 3 to 5.`);
  }
  if (bio.length < MIN_CHARS || bio.length > MAX_CHARS) {
    problems.push(`The bio has ${bio.length} characters; it needs ${MIN_CHARS} to ${MAX_CHARS}.`);
  }

  for (const { text, facts: ids } of sentences) {
    const quoted = `"${text}"`;
    // Braces would be run as Liquid by Jekyll.
    if (/<(?!\/?em>)|[{}]|\*\*/.test(text)) problems.push(`Only <em> markup is allowed: ${quoted}`);

    const cited = ids.map(id => byId.get(id)).filter(Boolean);
    if (!ids.length) problems.push(`No fact is named for: ${quoted}`);
    const unknown = ids.filter(id => !byId.has(id));
    if (unknown.length) problems.push(`Unknown fact ${unknown.join(', ')} named for: ${quoted}`);

    const supported = numbersIn(cited.map(f => f.text).join('\n'));
    const badNumbers = [...numbersIn(plain(text))].filter(n => !supported.has(n));
    if (badNumbers.length) problems.push(`${badNumbers.join(', ')} is not in the facts named for: ${quoted}`);

    const badNames = namesIn(text).filter(n => !contains(allFacts, n));
    if (badNames.length) problems.push(`${badNames.join(', ')} is not in any fact: ${quoted}`);
  }

  for (const { id, project } of facts.filter(f => f.project?.live)) {
    const about = sentences.filter(s => s.facts.includes(id)).map(s => plain(s.text));
    if (!about.some(t => contains(t, project.name))) {
      problems.push(`${project.name} (${id}) is ${project.upcoming ? 'upcoming' : 'under way'} and is not mentioned by that name.`);
    } else if (project.upcoming && project.start && !about.some(t => contains(t, project.start))) {
      problems.push(`${project.name} (${id}) is upcoming; say that it starts in ${project.start}.`);
    }
  }
  if (facts.some(f => f.project?.upcoming) &&
      /\b(?:all|those|these)\b[^.]{0,30}\bprojects have\b[^.]{0,15}\b(?:concluded|ended|finished)/i.test(bio)) {
    problems.push('The bio says that his projects have concluded, but there are upcoming ones.');
  }

  for (const { what, words } of checks.must_mention || []) {
    if (!sentences.some(s => words.every(w => contains(plain(s.text), w)))) {
      problems.push(`Missing: ${what} (one sentence with: ${words.join('; ').replace(/\|/g, ' or ')}).`);
    }
  }
  for (const { text, why } of checks.must_not_contain || []) {
    if (contains(bio, text)) problems.push(`"${text}" must not appear: ${why}.`);
  }
  const stamp = bio.match(new RegExp(`\\bas of ${MONTH} \\d{4}`, 'i'));
  if (stamp) problems.push(`"${stamp[0]}" must not appear: state current roles in the present tense.`);

  return problems;
}

module.exports = { checkBio, MIN_CHARS, MAX_CHARS };
