/**
 * The facts the published bio may rest on, each with a short id.
 *
 *   U1    name, title and department        scripts/config.js
 *   S1..  the hand-maintained fact sheet    scripts/data/bio-seed.md
 *   P1..  funded projects                   _data/projects.yml
 *   T1..  this year's courses               public/data/teaching.json
 *   R1..  his latest papers                 public/data/own-paper-claims.json
 *
 * The bio changes when these change, so a source belongs here only if it moves
 * when he does something. Citation counts, web mentions and social posts move by
 * themselves and stay out. To add a source, return more facts from collectFacts().
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const config = require('../config');
const { readBioSeed } = require('./bio-seed');
const { readProjects, projectState, projectName, warnIfOverdue } = require('./projects');

const DATA_DIR = path.join(__dirname, '../../public/data');
const CHECKS_PATH = path.join(__dirname, '../data/bio-checks.yml');
const MAX_PAPERS = 8;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'];

// projects.yml is the current version of this table.
const SKIPPED_SEED_SECTIONS = /^Competitive research projects/i;

/** Split the fact sheet into paragraphs and list items, each under its heading. */
function seedFacts(seed) {
  const facts = [];
  for (const section of seed.split(/^## /m).slice(1)) {
    const [heading, ...body] = section.split('\n');
    if (SKIPPED_SEED_SECTIONS.test(heading)) continue;
    for (const block of body.join('\n').split(/\n\s*\n|\n(?=(?:-|\d+\.) )/)) {
      const text = block
        .replace(/^(?:-|\d+\.) /, '')
        .replace(/\*+/g, '')
        .replace(/ \(Scope ID \d+\)/g, '') // expert-contract number, never published
        .replace(/\s+/g, ' ')
        .trim();
      if (text) facts.push({ id: `S${facts.length + 1}`, text: `${heading.trim()}: ${text}` });
    }
  }
  return facts;
}

function projectFacts(projects, now) {
  return projects.filter(p => p && p.title).map((p, i) => {
    warnIfOverdue(p, now);
    const state = projectState(p, now);
    const details = [`status: ${state}`];
    if (p.role) details.push(`his role: ${p.role}`);
    if (p.funder) details.push(`funder: ${p.funder}`);
    return {
      id: `P${i + 1}`,
      text: `Project ${p.title} [${details.join('; ')}] ${p.description || ''}`.trim(),
      project: {
        name: projectName(p),
        upcoming: state.startsWith('funded'),
        live: state === 'under way' || state.startsWith('funded'),
        start: p.start ? String(p.start).slice(0, 4) : null,
      },
    };
  });
}

function teachingFacts(teaching) {
  const courses = (teaching?.courses || []).filter(c => c.current && c.academic_year);
  const latest = courses.map(c => c.academic_year).sort().pop();
  const names = new Set(courses.filter(c => c.academic_year === latest)
    .map(c => `${c.english_title || c.title} (${c.level})`));
  return [...names].sort().map((name, i) => ({ id: `T${i + 1}`, text: `Course taught in ${latest}: ${name}` }));
}

function cleanTitle(title) {
  return String(title || '').replace(/\\"/g, '"').replace(/[{}]/g, '').replace(/&amp;/g, '&').trim();
}

function paperFacts(claims) {
  return [...(claims?.papers || [])]
    .sort((a, b) => b.year - a.year || (a.bibtexKey < b.bibtexKey ? -1 : 1))
    .slice(0, MAX_PAPERS)
    .map((p, i) => {
      const heading = `His paper "${cleanTitle(p.title)}" (${p.year})`;
      const body = [p.Summary, [].concat(p.Findings || []).join(' ')].filter(Boolean).join(' Findings: ');
      return {
        id: `R${i + 1}`,
        text: `${heading}. ${body}`,
        // The note's wording can be rewritten upstream; only the paper counts as news.
        fingerprint: heading,
      };
    });
}

function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
  } catch {
    return null;
  }
}

function readChecks() {
  return yaml.load(fs.readFileSync(CHECKS_PATH, 'utf8'));
}

/** Throws when a hand-maintained source is unreadable: a bio without it would lose facts. */
function collectFacts(now = new Date()) {
  const seed = readBioSeed();
  const projects = readProjects();
  if (!seed || !projects) throw new Error('bio-seed.md or projects.yml could not be read');
  return [
    { id: 'U1', text: `${config.name}, ${config.title}, ${config.department}, ${config.institution}` },
    ...seedFacts(seed),
    ...projectFacts(projects, now),
    ...teachingFacts(readJson('teaching.json')),
    ...paperFacts(readJson('own-paper-claims.json')),
  ];
}

/** Months named in the fact sheet that are over, so an appointment that ends counts as a change. */
function passedMonths(facts, now) {
  const passed = new Set();
  for (const { id, text } of facts) {
    if (!id.startsWith('S')) continue;
    for (const [label, month, year] of text.matchAll(/([A-Z][a-z]+) (\d{4})/g)) {
      const index = MONTHS.indexOf(month.toLowerCase());
      if (index !== -1 && now >= new Date(Date.UTC(Number(year), index + 1, 1))) passed.add(label);
    }
  }
  return [...passed].sort();
}

/** Fingerprint of everything that should make the bio change. */
function factsHash(facts, checks, now = new Date()) {
  const input = [facts.map(f => f.fingerprint || f.text), passedMonths(facts, now), checks];
  return crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 16);
}

module.exports = {
  collectFacts,
  factsHash,
  readChecks,
  _testing: { seedFacts, projectFacts, teachingFacts, paperFacts, passedMonths },
};
