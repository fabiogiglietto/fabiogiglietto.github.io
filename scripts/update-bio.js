/**
 * Updates the bio when its facts have changed.
 *
 *   node scripts/update-bio.js            update if needed (paid, needs credentials)
 *   node scripts/update-bio.js --check    say whether an update is needed (free); sets
 *                                         the step output "needed" in GitHub Actions
 *   node scripts/update-bio.js --prompt   print the prompt an update would send (free)
 */

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');
const { updateBio, planUpdate, _testing } = require('./generators/bio-updater');

if (process.argv.includes('--check')) {
  // If the check itself fails, let the update run into the same error and record it.
  let plan = { needed: true };
  try {
    plan = planUpdate();
  } catch (error) {
    plan.reason = error.message;
  }
  console.log(`Bio update ${plan.needed ? 'needed' : 'not needed'}: ${plan.reason}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `needed=${plan.needed}\n`);
} else if (process.argv.includes('--prompt')) {
  const { facts, checks } = planUpdate();
  const published = fs.readFileSync(path.join(__dirname, '../_includes/generated-about.html'), 'utf8');
  console.log(_testing.buildPrompt({ published, facts, checks, now: new Date() }));
} else {
  // Exit code 0 whatever happens: the published bio stays, the rest of the run goes on.
  updateBio();
}
