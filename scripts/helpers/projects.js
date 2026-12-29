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

/** The short name used in prose: "BRIDGE" for "BRIDGE — Building Resilient ...". */
function projectName(project) {
  return String(project.title).split(' — ')[0].trim();
}

function warnIfOverdue(project, now = new Date()) {
  if (project.status === 'Planned' && project.start && Number(String(project.start).slice(0, 4)) <= now.getUTCFullYear()) {
    console.warn(`projects.yml: "${project.title}" is still marked Planned but was due to start in ${project.start} — set it to Active once it has started`);
  }
}

module.exports = { readProjects, projectState, projectName, warnIfOverdue };
