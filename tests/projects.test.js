/**
 * Tests for scripts/helpers/projects.js.
 */

const { readProjects, projectState, projectName, warnIfOverdue } = require('../scripts/helpers/projects');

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

describe('warnIfOverdue', () => {
  test('warns when a planned project has reached its start year', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    warnIfOverdue({ title: 'X', status: 'Planned', start: 2027 }, NOW);
    expect(warn).not.toHaveBeenCalled();
    warnIfOverdue({ title: 'X', status: 'Planned', start: 2027 }, new Date('2027-02-01T00:00:00Z'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('set it to Active'));
    warn.mockRestore();
  });
});

describe('projects.yml', () => {
  test('every project has a title and a known state', () => {
    const projects = readProjects();
    expect(projects.length).toBeGreaterThan(0);
    for (const p of projects) {
      expect(projectName(p)).toBeTruthy();
      expect(projectState(p, NOW)).not.toBe('status unknown');
    }
  });

  test('the short name is the part before the dash', () => {
    expect(projectName({ title: 'BRIDGE — Building Resilient Insights' })).toBe('BRIDGE');
    expect(projectName({ title: 'No dash here' })).toBe('No dash here');
  });
});
