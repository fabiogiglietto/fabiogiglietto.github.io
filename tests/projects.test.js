/**
 * Tests for scripts/helpers/projects.js and its place in the bio prompts.
 */

const { readProjects, formatProjects, projectState } = require('../scripts/helpers/projects');
const { _testing: about } = require('../scripts/generators/about-generator');
const { _testing: reviewer } = require('../scripts/generators/bio-reviewer');

const NOW = new Date('2026-12-29T00:00:00Z');

describe('projectState', () => {
  test('describes each status', () => {
    expect(projectState({ status: 'Ended', end: '2026-02' }, NOW)).toBe('concluded 2026-02');
    expect(projectState({ status: 'Active', start: 2017 }, NOW)).toBe('under way');
    expect(projectState({ status: 'Planned', start: 2027 }, NOW)).toMatch(/not yet started.*2027/);
    expect(projectState({ status: 'Planned' }, NOW)).toBe('funded, not yet started');
  });

  test('a passed end date overrides a status nobody updated', () => {
    const project = { status: 'Active', end: '2028-04' };
    expect(projectState(project, new Date('2028-04-30T00:00:00Z'))).toBe('under way');
    expect(projectState(project, new Date('2028-05-01T00:00:00Z'))).toBe('concluded 2028-04');
    expect(projectState({ status: 'Active', end: 2027 }, new Date('2027-12-31T00:00:00Z'))).toBe('under way');
    expect(projectState({ status: 'Active', end: 2027 }, new Date('2028-01-01T00:00:00Z'))).toBe('concluded 2027');
  });

  test('a start date alone never makes a planned project under way', () => {
    expect(projectState({ status: 'Planned', start: 2027 }, new Date('2027-06-01T00:00:00Z'))).toMatch(/not yet started/);
  });
});

describe('formatProjects', () => {
  test('warns when a planned project has reached its start year', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    formatProjects([{ title: 'X', status: 'Planned', start: 2027 }], NOW);
    expect(warn).not.toHaveBeenCalled();
    formatProjects([{ title: 'X', status: 'Planned', start: 2027 }], new Date('2027-02-01T00:00:00Z'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('set it to Active'));
    warn.mockRestore();
  });

  test('returns nothing without projects', () => {
    expect(formatProjects(null)).toBe('');
    expect(formatProjects([])).toBe('');
  });
});

describe('projects in the bio', () => {
  test('every project on the projects page reaches the prompt data', () => {
    const projects = readProjects();
    const block = about.formatDataForPrompt({ projects });
    expect(projects.length).toBeGreaterThan(0);
    for (const { title } of projects) expect(block).toContain(title);
  });

  test('the block is left out when the file cannot be read', () => {
    expect(about.formatDataForPrompt({ projects: null })).not.toContain('FUNDED PROJECTS');
  });

  test('the reviewer ranks the project list above the fact sheet', () => {
    expect(reviewer.buildPrompt('<p>x</p>', 'y')).toMatch(/FUNDED PROJECTS is ground truth.*outranks/);
  });

  test('no prompt hardcodes a project status', () => {
    const fs = require('fs');
    const source = fs.readFileSync(require.resolve('../scripts/generators/about-generator'), 'utf8');
    expect(source).not.toMatch(/no external grant|\(concluded \d{4}\)/i);
  });
});
