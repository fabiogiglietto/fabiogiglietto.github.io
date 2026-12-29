/**
 * Funded-projects loader for generated prose.
 *
 * `_data/projects.yml` is the hand-maintained list behind the projects page. It
 * is also the only place a new grant is recorded, so the bio must read it: while
 * it did not, the page listed newly funded projects and the bio went on saying
 * that everything had concluded.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const PROJECTS_PATH = path.join(__dirname, '..', '..', '_data', 'projects.yml');

/** True once a "YYYY" or "YYYY-MM" end date is over. */
function hasEnded(end, now) {
  const match = /^(\d{4})(?:-(\d{2}))?$/.exec(String(end ?? ''));
  if (!match) return false;
  // First instant after the end month, or after the end year when no month is given.
  return now >= new Date(Date.UTC(Number(match[1]), match[2] ? Number(match[2]) : 12, 1));
}

/**
 * Where a project stands today. An end date that has passed wins over a status
 * nobody updated. A start date never promotes "Planned" to "under way": starts
 * slip, so that change is made by hand.
 */
function projectState(project, now = new Date()) {
  if (project.status === 'Ended' || hasEnded(project.end, now)) {
    return project.end ? `concluded ${project.end}` : 'concluded';
  }
  if (project.status === 'Planned') {
    return project.start
      ? `funded, not yet started, due to start in ${project.start}`
      : 'funded, not yet started';
  }
  if (project.status === 'Active') return 'under way';
  return 'status unknown';
}

/** @return {Array|null} null when the file is missing or unusable. */
function readProjects() {
  try {
    const projects = yaml.load(fs.readFileSync(PROJECTS_PATH, 'utf8'));
    return Array.isArray(projects) ? projects : null;
  } catch (err) {
    console.error('Error reading projects.yml:', err.message);
    return null;
  }
}

/** One line per project, or '' when there are none. */
function formatProjects(projects, now = new Date()) {
  if (!Array.isArray(projects)) return '';
  return projects
    .filter(p => p && p.title)
    .map(p => {
      if (p.status === 'Planned' && Number(String(p.start ?? '').slice(0, 4)) <= now.getUTCFullYear()) {
        console.warn(`projects.yml: "${p.title}" is still marked Planned but was due to start in ${p.start} — set it to Active once it has started`);
      }
      const facts = [`status: ${projectState(p, now)}`];
      if (p.role) facts.push(`his role: ${p.role}`);
      if (p.funder) facts.push(`funder: ${p.funder}`);
      return `- ${p.title} [${facts.join('; ')}]\n  ${p.description || ''}\n`;
    })
    .join('');
}

module.exports = { readProjects, formatProjects, projectState };
