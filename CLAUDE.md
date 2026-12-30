# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview
Jekyll-based GitHub Pages academic website for Fabio Giglietto. Integrates automated data collection from external APIs (ORCID, Google Scholar, Scopus, Web of Science, GitHub, social media) with AI-generated content via Google Gemini API. A daily GitHub Actions workflow runs data collection and commits updated JSON/HTML.

## Essential Commands
- **Local development**: `bundle exec jekyll serve` (or `npm run serve`)
- **Build site**: `bundle exec jekyll build` (or `npm run build`)
- **Full data collection + generation**: `npm run collect` (runs all collectors then all generators sequentially)
- **Install dependencies**: `npm install` && `bundle install`
- **Tests**: `npm test` (Jest, tests in `tests/`), `npm run test:watch`, `npm run test:coverage`
- **Lint**: `npm run lint` (ESLint on `scripts/` and `tests/`), `npm run lint:fix`
- **Format**: `npm run format:check` (Prettier), `npm run format`
- **Bio**: `npm run update-bio` (paid, only runs when a fact changed); `-- --check` and `-- --prompt` are free
- **Individual generators**: `npm run generate-teaching`, `npm run generate-bibtex`

## API Keys (`.env` file)
- `GEMINI_API_KEY`: Required for AI content generation and web search grounding. Model IDs live in `scripts/helpers/gemini-client.js` (`MODELS.FLASH`) — reference those rather than hardcoding a version here.
- `WOS_API_KEY`, `SCOPUS_API_KEY`, `S2_API_KEY`: Publication citation sources
- `LINKEDIN_ACCESS_TOKEN`, `MASTODON_ACCESS_TOKEN`: Social media collection. `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET` are optional and used only to check when the LinkedIn token expires — see [LinkedIn posts](#linkedin-posts)
- All collectors handle missing keys gracefully (return `null`, don't throw)

## Pipeline position

This site is the **third stage** of a four-repo research pipeline:
`toread` → `research-radio` → **fabiogiglietto.github.io** → `fg-zettelkasten`.
The `toread.js` and `research-radio.js` collectors fetch the upstream
`feed.json` and `episodes.json` artifacts at build time. Full DAG and
orchestration model: https://github.com/fabiogiglietto/toread/blob/main/PIPELINE.md

## Architecture

### Data Pipeline (`scripts/collect-all.js`)
The pipeline runs in phases:
1. **Phase 1 — Parallel collection**: All collectors in `scripts/collectors/` run via `Promise.all`, each fetching from an external API. Output saved to `public/data/*.json`.
2. **Phase 2 — Publications aggregation**: `publications-aggregator.js` merges and deduplicates publications from ORCID, Scholar, WoS, Scopus, Semantic Scholar, Crossref, and ORA into `aggregated-publications.json`.
3. **Phase 3 — Social media aggregation**: Merges social posts into `_data/news.yml` with AI-powered deduplication.
4. **Phase 4 — Generation**: Generators write HTML/JSON to `public/data/` and `_data/`. Teaching uses the Gemini API, ungrounded. The bio is not part of `collect-all.js`; see [The bio](#the-bio).

### Collector Interface
All collectors export `{ collect: async () => data | null }`. See `scripts/collectors/README.md` for the full standard and how to add new collectors. Register new collectors in `collect-all.js`.

### Centralized Config
`scripts/config.js` is the single source of truth for all personal identifiers (ORCID ID, Scholar ID, social handles, institutional URLs). Collectors import from here rather than hardcoding values.

### Data Locations
- `public/data/*.json` — Raw and aggregated collector output (committed, used by Jekyll)
- `_data/*.yml` and `_data/*.json` — Jekyll data files (some copied from `public/data/` during collection)
- `_includes/generated-*.html` — AI-generated HTML fragments included by pages
- `_layouts/` — Jekyll page layouts (`default`, `page`, `publication`, `publications`, `project`, `projects`, `teaching`)

### Jekyll Site Structure
`index.html` composes the homepage from includes: `profile-card`, `generated-about`, `recent-publications`, `research-projects`, `toread-papers`, `web-mentions`, plus an inline News & Updates list from `_data/news.yml`. Top-level pages: `publications.html`, `projects.html`, `teaching.html`.

### Visual style (MINE × Uniurb)
The site uses the look of the MINE × Uniurb slide template: palette, fonts and
map-grid variables sit at the top of `assets/css/main.css`. Gold and light blue
are for nodes and arcs only, never text on a light ground; red is never used for
small text. On publication lists a red and gold node marks a paper with a podcast
episode (`has-podcast`). The site is Fabio's personal, experimental presence, kept
separate from the institution: do not add the Uniurb or MINE logos to its
masthead, footer or other site branding.

### CI/CD
GitHub Actions workflow (`.github/workflows/`) runs daily at 06:00 UTC:
- Core data collection runs every day
- The bio is updated on any run that finds one of its facts changed; see [The bio](#the-bio)
- Teaching generation runs monthly (1st of month only)
- The environment variable `SKIP_TEACHING_GENERATION` controls skipping in `collect-all.js`

### Failure alerting (#pipeline-ops)
Two paths, both ending in `ops-autofix.yml` (Claude triage → fix PR, or an
escalation that tells a human exactly what to do):
- **Hard failures** — a step of Update Website Data or `pages-build-deployment`
  fails.
- **Soft failures** — the run passes but a source degrades. Collectors never fail
  a run, so `scripts/health.js` classifies each result (`failed`, `empty`,
  `dropped`) and checks the published bio. `public/data/health.json`
  keeps the state. Alerts fire **only on transitions**: a source degrades after 3
  consecutive bad runs (content checks after 1), and recovers after 2 good ones.
  A chronic problem is posted once. Dry run: `node scripts/health-report.js --dry-run`.
- Escalations are recorded as `ops-autofix` issues carrying the signature, so the
  same failure is not re-triaged on every run. Health issues close themselves on
  recovery; close the others by hand when fixed.
- **No mock data, anywhere.** A collector that fails returns `null` and the last
  real file is kept; a fact the source does not give stays missing (no default
  credits, years or class times). Mock fallbacks used to publish invented data:
  Semantic Scholar citation counts (2026-02-24 to 2026-11-07), hardcoded WoS
  counts for three papers, a fake social-media feed, made-up class times
  and rooms on the teaching page, and course codes, semesters and credits
  guessed when the university page did not give them. WoS returns `citations: []` on this
  subscription, so its counts are `null` (unknown). `tests/health.test.js`
  fails if a mock fallback reappears in `scripts/` or `assets/js/`.

## Key Conventions
- Collectors return `null` on failure — never throw from the top-level `collect()` function
- Generated content files are prefixed with `generated-`
- Social media deduplication uses Gemini API with fallback to string-similarity
- `sanitize-html` is used to clean AI-generated HTML before writing to includes

## LinkedIn posts

The News & Updates aggregator reads LinkedIn through the **Member Data
Portability API** (`scripts/helpers/linkedin-portability.js`): Snapshot API,
`MEMBER_SHARE_INFO` domain, scope `r_dma_portability_self_serve`. It is the
EU-DMA self-serve product, open to members in the EEA and Switzerland, and the
app must be attached to LinkedIn's "Member Data Portability (Member) Default
Company" page. Setup: `API_SETUP.md`.

Do not go back to `/v2/posts`, `/v2/ugcPosts` or `/v2/shares`. They need
`r_member_social`, which LinkedIn grants to approved partners only; the earlier
integration was built on them and no LinkedIn post ever reached `news.yml`.

- **The token is renewed by hand.** It lasts one year — the current one expires
  on 2027-10-01 — and nothing refreshes it. The previous one
  expired on 2025-08-08 and went unnoticed for fourteen months, because
  LinkedIn collection never fails the run — the 401 was only a log line. It now
  raises a `LinkedIn` warning annotation on the Actions run — on failure, and
  from 14 days before expiry when the client ID and secret are set.
- **Only public feed posts are published.** `selectPublicPosts()` keeps
  visibility `MEMBER_NETWORK` (the snapshot's label for an ordinary "Anyone"
  post) and `PUBLIC`, and drops every other value, including ones it has never
  seen. Verified 2026-10-02: all 122 rows were `MEMBER_NETWORK`, and 11 of 12
  sampled — every recent one — were readable logged-out; the exception was a
  2011 post. The label for a connections-only post has not been observed, so
  do not widen the allow-list on a guess. Each run logs the values it saw.
- **Group posts are dropped by their link, not their visibility.** They carry
  `MEMBER_NETWORK` too; only the `urn:li:groupPost` in `ShareLink` tells them
  apart. Undated rows are dropped rather than dated today.
- The snapshot is built after consent, one domain at a time: profile data came
  within minutes, `MEMBER_SHARE_INFO` between 7 and 24 hours later. Until then
  the domain answers 404.
- The snapshot endpoint accepts `Linkedin-Version: 202312` only (anything else
  is a 426), and its `paging.total` is unreliable — pages are followed until
  there is no `next` link or a 404. In practice all 122 rows came on one page,
  newest first.

## Dependency pins

`sanitize-html` is pinned **exactly** to `2.17.5` — the only exact pin in
`package.json`, and not a mistake. `2.17.6` switched to an ESM-only
`htmlparser2@12` and declares `node >= 22.12`, while CI and local development
run node 20. There it still loads at runtime (node 20.19 supports
`require(ESM)`), but it breaks Jest's CJS transform: `require('sanitize-html')`
throws `Cannot use import statement outside a module`, which fails
`tests/bio-updater.test.js` as a whole and silently drops its tests from the
count. A caret range would let a plain `npm install` reintroduce
that; `npm ci` alone would not catch it. Lift the pin when
`.github/workflows/update-site.yml` moves `node-version` to 22.

## AI cost controls

### Gemini
Google Search grounding is billed **per search query** (~€0.012 each) and one
grounded call runs an agentic multi-query loop, so it dominates the API bill.
Thinking tokens are billed as **output** (~6x the input rate) on every call.

- **Only `websearch.js` may enable `googleSearch`** — one call site, TTL-cached
  (below). Every other call site, including every retry, runs ungrounded. Google
  News RSS and Crossref Event Data cover fresh mentions for free. A generator
  that needs recency reads the validated mentions in `public/data/websearch.json`
  rather than issuing a grounded call of its own.
- Grounded discovery runs at most once per `WEBSEARCH_DISCOVERY_TTL_HOURS`
  (default 72), cached in `public/data/websearch-discovery-cache.json`. Set
  `FORCE_WEBSEARCH_DISCOVERY=1` to bypass the cache.
- Every `generateContent` call must pass a `config` with `maxOutputTokens` and a
  `thinkingConfig: { thinkingLevel: 'low' }`. Gemini 3.8 Flash cannot turn
  thinking off (`thinkingBudget` is replaced, `minimal` is an error), and
  thinking counts against `maxOutputTokens`, so never size a cap for the visible
  answer alone. Send no `temperature`. `tests/websearch.test.js` asserts this
  on the config objects, and `tests/gemini-wire.test.js` asserts it one layer
  down — it points a real client at a local HTTP server via
  `httpOptions.baseUrl` and checks the cost controls actually survive into the
  request body, so an SDK upgrade that silently stops forwarding
  `thinkingConfig` fails a test instead of the invoice. No network, no key, no
  billing. Run it by hand when bumping `@google/genai`: nothing runs on
  `pull_request`, so Dependabot will not run it for you.
- Retries must not re-issue grounding — the failed call may already have been
  billed for its searches.
- The collector logs a `[cost]` line per grounded call (grounding chunks + token
  counts); check it in the Actions log rather than waiting for the monthly bill.
  Its `search queries reported` figure is usually 0 — the API often omits
  `webSearchQueries` even when searches *were* billed. Treat token counts and
  grounding chunks as the reliable signals; the query count only ever confirms
  searches happened, never that they didn't.

### The bio
`scripts/generators/bio-updater.js` updates `_includes/generated-about.html` with
one Claude call, and only when a fact has changed. It replaced a weekly Gemini
rewrite, a second-model review and the guards around them (2026-12): a full
rewrite lost different facts every week, and the Monday schedule was skipped
whenever GitHub started the run late.

1. **Facts** (`scripts/helpers/bio-facts.js`): title and department from
   `config.js`, the fact sheet, `_data/projects.yml`, this year's courses, his
   latest papers. Each has an id. Their hash is kept in
   `public/data/bio-state.json`; same hash, no call. An end date in
   `projects.yml` or a month named in the fact sheet passing changes the hash.
   Add a source only if it moves when he does something: citation counts, web
   mentions and social posts change by themselves and are left out on purpose.
2. **Update**: Claude gets the published text and the facts, keeps what is still
   right word for word, and names the facts behind each sentence.
3. **Checks in code** (`scripts/helpers/bio-checks.js`): every sentence names real
   facts; numbers appear in those facts; names appear in some fact; projects under
   way or upcoming are mentioned, the latter with their start year; and everything
   in `scripts/data/bio-checks.yml` is there. That file is maintained by hand:
   **to make sure the bio always mentions something, add a line to it**.
4. A failed draft gets one correction. If that fails, the published bio stays, the
   same facts are not paid for again for 7 days, and site health reports "Bio
   update". API errors are retried on the next run. **Never add a fallback text.**

The checks prove a sentence points at real facts, not that its paraphrase is
right. `bio-state.json` lists each sentence with its facts for a human to compare.
Thinking bills as output and counts against `max_tokens`, so **every Anthropic
call must pass explicit `max_tokens` and `output_config.effort`**
(`tests/bio-updater.test.js` asserts it).

### `bio-seed.md` is a fact sheet, not a draft
`scripts/data/bio-seed.md` holds confirmed facts, not text to reuse. It decides
titles, roles, funders, appointments, memberships and software authorship. Both
kastens read it too, so do not move it or change its format.

**Projects come from `_data/projects.yml`, not from the fact sheet**
(`scripts/helpers/projects.js`); its projects table is skipped. A new grant, or one
that starts, is a one-line edit in `projects.yml`. Never write a project's status
into a prompt: "no external grant is currently active" was hardcoded, so the bio
kept saying every project had concluded after new ones were funded.

The stamp is maintained by hand — nothing in the pipeline refreshes it.
`readBioSeed()` checks it on every read and logs in the Actions log: a warning at
6 months, an error at 12 ("no longer verified"). When either fires, review the
"as of" claims — current title, active programmes, live appointments — and
re-stamp the file.

Keep the seed free of instructions to the writer. Notes like "do not claim X"
belong in the prompts; putting them in the facts file is what tipped the model
into copy mode in the first place, and they get published.

### Google News RSS gives titles, not evidence
Its `<description>` repeats the title and outlet (verified live: three sampled
items added zero words), and its `/rss/articles/` URLs serve an interstitial —
none of them redirects to the article (checked again 2026-12-26), and the token
carries no embedded URL to decode. So the validator judges person-match from a headline
alone for every Google-News-sourced mention. That is how an article about a
different researcher was confirmed as being about Fabio.

`scripts/helpers/article-page.js` closes the gap **wherever the link is direct**:
it reads the page itself, at no API cost, and reports whether the page exists,
names Fabio, and states a publication date (cached in
`public/data/websearch-page-cache.json`; `ok` kept, anything else asked again
after 7 days). It runs before the validator, so pages that are gone or never name
him cost no Gemini call. Grounded search does return addresses that do not exist:
of ten BergamoNews and Open links it gave us, one worked on 2026-12-26. Those were
addresses the model wrote itself: the prompt asked for JSON, and every run then
came back with 0 grounding chunks. `discoveryPrompt()` asks for prose and
`resultsFromGrounding()` reads only the chunks. If the `[cost]` line still shows 0
chunks, grounded search is finding nothing we can use.

### Web mentions are published from the archive
`websearch.json` is not the last run's results. Each run adds its confirmed
mentions to `websearch-history.json`, and `selectPublishedMentions()` builds the
published list from the whole archive, so an article stays when a later search
misses it. The archive is append-only and keeps weak entries; the rules are
applied when publishing:

- **News only.** `isNewsArticle()` drops papers, conference sites, podcast
  listings, course pages, social networks and his own projects' sites. To hide
  another kind of page, extend `NOT_NEWS_HOSTS` / `NOT_NEWS_PATH`; do not edit the
  archive.
- **Named but not the subject.** A page can name him only in a photo credit. Add
  its headline to `config.hiddenMentions`.
- **No guessed dates.** `trustedDate()` accepts the Google News feed date, the
  date the page states, or the one in its address. Model estimates and
  `Last-Modified` headers once dated a January 2026 article May 2025; an item with
  no trusted date is not published.
- **No unread links.** An address from grounded search is published only once its
  page has been read. A site that blocks the runner therefore shows up only
  through Google News or Bing.
- **One entry per article.** Copies merge, preferring a page that has been read.
- **Google News links stay as they are** unless another copy has the direct
  address; they do not redirect, and decoding them needs an undocumented RPC.
- **Bing News** (`fetchBingNews()`, free) gives direct links and loose matching, so
  it also runs the wider searches: `config.newsQueries` and recent paper titles. A
  result counts only once his full name has been read on the page. It is off
  (`config.bingNewsEnabled`) until Fabio accepts its personal-use terms.

### Sourcing rule for generated prose
**Nothing may be asserted that is not stated in Fabio's own publications, his own
social media posts, or `scripts/data/bio-seed.md`.** Web mentions establish THAT
his work was covered and where — never what the research found.

A web mention supports one statement only: that the named outlet published
something about him, on that date. It does **not** support claims about a third
party's actions — a broadcast featuring the work, an institution acting on it,
legislation following from it. Those may be asserted only if the bio seed states
them. Verified 2026-08-20: an article credited Rai 3's *Report* (12 Apr 2026)
with featuring this research; the episode in fact attributed the analysis to "a
group of Democratic Party politicians" and never mentioned Uniurb. A generated
bio published the false claim.

This is not pedantry. The Meta political-content paper finds that extremist
accounts offset a per-post reach decline by *posting more often*; Italian
coverage rendered that as "Facebook premia gli estremisti", asserting algorithmic
promotion the paper does not claim. An earlier bio repeated the press framing.

`scripts/collectors/own-paper-claims.js` supplies the authority: it pulls the
Summary / Key Contributions / Findings sections of his own fg-zettelkasten notes
into `public/data/own-paper-claims.json`. Own papers are found by intersecting
`own-publications.json` bibtex keys with the kasten's `state.json`, then
confirming `kind: own` in the note frontmatter — so only ~26 notes are fetched,
not all ~278, and note bodies are cached by the kasten's `content_hash`.

The bio gets this block and no web mentions at all.

### Anthropic auth (Workload Identity Federation)
CI holds **no `ANTHROPIC_API_KEY`**. The workflow mints a GitHub OIDC token and
the SDK exchanges it for a short-lived access token. Configure via the Claude
Console (Settings → Workload identity → Connect workload → GitHub Actions); it
creates a service account, federation issuer and federation rule. Put the three
resulting IDs in repository **variables** (not secrets — they are identifiers,
not credentials): `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`,
`ANTHROPIC_SERVICE_ACCOUNT_ID`.

- **Never set `ANTHROPIC_API_KEY` anywhere the workflow can see it** — including
  `.env`, which the collectors load. It outranks federation in the SDK's
  credential precedence and shadows it silently.
- Scope the federation rule to `refs/heads/main` on this repo specifically. A
  loose `subject_prefix` without a `ref` constraint also matches `pull_request`
  runs from forks, and this repository is public.
- The workflow's `permissions:` block must keep `contents: write` enumerated
  alongside `id-token: write` — declaring the block drops every scope not listed,
  and the auto-commit step needs write access.
- The OIDC token is fetched inside the bio step, not at job start: it
  expires ~5 minutes after issuance and `npm run collect` runs long before it.
