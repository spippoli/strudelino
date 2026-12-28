// SPDX-License-Identifier: AGPL-3.0-or-later
// The daily try on the live strudel.cc (.github/workflows/examples-daily.yml): whether to try now, and the one issue that says that it fails (DAILY.md).
//   node daily.mjs plan      before the tries. Prints try=true or try=false
//   node daily.mjs report    after them. Opens, updates or closes the issue, and prints bad=true or bad=false
// GitHub keeps all that this must remember: the runs of the workflow, and the issue itself. It uses nothing from npm, and asks nothing to strudel.cc. What the
// tries say of themselves comes from jobs that ran both, so it is not trusted: only known words, and names without a character that means something to GitHub.
import { appendFileSync } from 'node:fs';

const WORKFLOW = 'examples-daily.yml';
/** The job that only runs after a failure: how the next run knows. The run itself does not fail, or GitHub would write to the maintainer at the first one. */
export const FAILED_JOB = 'It failed';
const US = 'github-actions[bot]';
const HOUR = 3_600_000;

/** What it says at the top of the issue, for the next run. */
const MARK = /^<!-- examples-daily (lasts|over) since=(\d{4}-\d\d-\d\dT[\d:.]+Z) run=(\d+) what=([\w:,.-]*) -->/;
const mark = (state, { since, run }, what) => `<!-- examples-daily ${state} since=${since} run=${run} what=${what} -->`;

/** How a try went, from what the job that called it is given: passed, failed, down, none (that commit has no examples), or broken: it could not even try. */
export function went({ result, outputs } = {}) {
  if (result === 'skipped') return 'none';
  return result === 'success' && ['passed', 'failed', 'down', 'none'].includes(outputs?.result) ? outputs.result : 'broken';
}

/** The names of the tests that failed, fit for a line of code in an issue: there GitHub sees no mention, link, command or markup. */
export const names = (failed) => [...new Set(String(failed ?? '').split('|').map((name) => name.replace(/[^A-Za-z0-9 .,:'()-]/g, '').trim().slice(0, 100)))].filter(Boolean).slice(0, 20);

/** What the tries found. `published`: the version that was tried, '' if there is none, undefined if npm did not say. */
export function found({ main, version, published }) {
  // main always has examples: if they are not found, the workflow looks in the wrong place
  const of = went(main), tries = [{ library: 'main', how: of === 'none' ? 'broken' : of, names: names(main?.outputs?.failed) }];
  if (version === undefined) tries.push({ library: 'published', how: 'broken', names: [] });
  else if (version) tries.push({ library: 'published', version, how: went(published), names: names(published?.outputs?.failed) });
  return tries;
}

const isBad = ({ how }) => how !== 'passed' && how !== 'none';

/** One line for each try. */
function lines(tries) {
  const said = { passed: 'plays', failed: 'fails', down: 'fails, and strudel.cc does not answer', broken: 'could not be tried', none: 'has no examples to play' };
  const all = tries.map(({ library, version, how, names }) => {
    const which = library === 'main' ? 'The Library from `main`' : `The published Library${version ? ` ${version}` : ''}`;
    return `- ${which}: ${library === 'published' && !version ? 'npm did not say which one it is' : `**${said[how]}**`}${isBad({ how }) && names.length ? `: ${names.map((n) => `\`${n}\``).join(', ')}` : ''}`;
  });
  if (tries.length === 1) all.push('- No Library is published yet: only that from `main` is tried');
  return all.join('\n');
}

const STRUDEL = '[what Strudel changed](https://codeberg.org/uzu/strudel/commits/branch/main)';

/** What it most likely is, and what to look at first. */
function meaning(tries) {
  const { main, published } = Object.fromEntries(tries.map((t) => [t.library, t.how]));
  if (main === 'failed' && published === 'passed') {
    return ['The Library from main fails on strudel.cc', 'What people use still plays, so it is most likely not Strudel: the cause is on `main`. Look first at what was merged since it last played.'];
  }
  if (published === 'failed' && main === 'passed') {
    return ['The published Library fails on strudel.cc', '**People who use Strudelino have this problem now**, and `main` does not. Look first at whether `main` already has the fix: then a new version is all that it takes.'];
  }
  if (main === 'failed' && !published) {
    return ['Strudelino fails on strudel.cc', `strudel.cc changed something that the Library or the examples use, or the cause is on \`main\`: there is no published Library to tell which. Look first at the errors of the run, then at what was merged and at ${STRUDEL} since it last played.`];
  }
  if (main === 'failed' || published === 'failed') {
    return ['Strudelino fails on strudel.cc', `strudel.cc most likely changed something that the Library or the examples use${published === 'failed' ? ', and **people who use Strudelino have this problem now**' : ''}. Look first at the errors of the run, then at ${STRUDEL} since it last played.`];
  }
  if (main === 'broken' || published === 'broken') {
    return ['The daily try on strudel.cc does not run', 'This says nothing about Strudel: the run stopped before the examples were played, or npm did not answer. Look first at the step that is red in the run.'];
  }
  return ['strudel.cc does not answer', 'Strudel is down, or cannot be reached from GitHub. Look first at whether <https://strudel.cc> opens for you. If it does not, there is nothing to do here.'];
}

const minute = (iso) => `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/**
 * What to do with the issue. `last`: the latest issue of ours, if any. `previous`: the scheduled run before this one, if any, and whether it failed.
 * One good try ends the problem. An issue that somebody closed too early is opened again: there is never a second one for the same problem.
 */
export function decide({ tries, last, previous, scheduled, now, run, link }) {
  const bad = tries.some(isBad), [, state, since, first, before] = MARK.exec(last?.body ?? '') ?? [], lasts = state === 'lasts';
  const what = tries.map(({ library, how }) => `${library}:${how}`).join();
  const text = (began, state) => {
    const [title, look] = meaning(tries);
    return { title, body: [
      mark(state, began, what), lines(tries),
      `Failing since ${minute(began.since)} ([that run](${link(began.run)})). Last try: ${minute(now)} ([its run](${link(run)})).`, look,
      `What to do is in [\`library/DAILY.md\`](${link()}/blob/main/library/DAILY.md). CI writes this text again at each try, and closes the issue when all plays again: write in the comments.`,
    ].join('\n\n') };
  };
  if (!bad) {
    if (!lasts) return { bad, why: 'all is well' };
    const comment = `It plays again since ${minute(now)} ([the run](${link(run)})).`;
    return { bad, why: 'it is over', change: { state: 'closed', state_reason: 'completed', body: last.body.replace(MARK, mark('over', { since, run: first }, before)) }, comment: last.state === 'open' ? comment : undefined };
  }
  if (lasts) {
    const again = last.state !== 'open', comment = again || before !== what ? `${again ? 'It still fails' : 'It changed'}, ${minute(now)} ([the run](${link(run)})):\n\n${lines(tries)}` : undefined;
    return { bad, why: 'it lasts', change: { state: 'open', ...text({ since, run: first }, 'lasts') }, comment };
  }
  if (!scheduled) return { bad, why: 'it failed. Only scheduled runs open an issue' };
  if (!previous?.failed) return { bad, why: 'it failed for the first time: an issue is opened if the next try fails too' };
  if (new Date(now) - new Date(previous.at) < HOUR) return { bad, why: 'it failed twice, but in less than an hour: an issue is opened if the next try fails too' };
  return { bad, why: 'it failed twice', open: text({ since: previous.at, run: previous.id }, 'lasts') };
}

/** Whether to try now. The day's second run is only there to try again after a failure. */
export const wanted = ({ previous, now }) => !previous || previous.failed || new Date(now) - new Date(previous.at) > 12 * HOUR;

/** GitHub, as far as this needs it. `api`: its address, `repo`: owner/name. */
export function github({ api, repo, token }) {
  const ask = async (method, path, body) => {
    const response = await fetch(`${api}/repos/${repo}/${path}`, {
      method, signal: AbortSignal.timeout(30_000), body: body && JSON.stringify(body),
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', ...(body && { 'content-type': 'application/json' }) },
    });
    if (!response.ok) throw new Error(`GitHub answers ${response.status} to ${method} ${path}`);
    return response.json();
  };
  return {
    /** the last scheduled run before `run`. One that stopped half-way counts as a failure: it did not see that all is well */
    async previous(run) {
      const { workflow_runs: runs } = await ask('GET', `actions/workflows/${WORKFLOW}/runs?event=schedule&branch=main&status=completed&per_page=20`);
      const [last] = runs.filter(({ id }) => id !== Number(run)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      if (!last) return undefined;
      const { jobs } = await ask('GET', `actions/runs/${last.id}/jobs?per_page=100`);
      return { id: last.id, at: last.created_at, failed: last.conclusion !== 'success' || jobs.some(({ name, conclusion }) => name === FAILED_JOB && conclusion === 'success') };
    },
    /** the latest issue that this script opened, open or closed */
    async last() {
      const issues = await ask('GET', `issues?state=all&creator=${encodeURIComponent(US)}&sort=created&direction=desc&per_page=100`);
      return issues.find(({ user, body, pull_request: pr }) => !pr && user?.login === US && MARK.test(body ?? ''));
    },
    open: (issue) => ask('POST', 'issues', issue),
    change: (number, change) => ask('PATCH', `issues/${number}`, change),
    comment: (number, body) => ask('POST', `issues/${number}/comments`, { body }),
  };
}

/** Does what `decide` says. */
export async function report(hub, about) {
  const [previous, last] = [about.scheduled ? await hub.previous(about.run) : undefined, await hub.last()];
  const { open, change, comment, ...said } = decide({ ...about, previous, last });
  if (open) await hub.open(open);
  if (change) await hub.change(last.number, change);
  if (comment) await hub.comment(last.number, comment);
  return said;
}

if (import.meta.main) {
  const { GITHUB_API_URL: api, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run, GITHUB_SERVER_URL: server, GITHUB_EVENT_NAME: event, GITHUB_STEP_SUMMARY: summary } = process.env;
  const hub = github({ api, repo, token: process.env.GH_TOKEN }), now = new Date().toISOString(), scheduled = event === 'schedule';
  if (process.argv[2] === 'plan') {
    console.log(`try=${!scheduled || wanted({ previous: await hub.previous(run), now })}`);
  } else if (process.argv[2] === 'report') {
    const tries = found({ main: JSON.parse(process.env.MAIN), published: JSON.parse(process.env.PUBLISHED), version: process.env.NPM === 'success' ? process.env.VERSION : undefined });
    const link = (id) => `${server}/${repo}${id ? `/actions/runs/${id}` : ''}`;
    const { bad, why } = await report(hub, { tries, scheduled, now, run, link });
    if (summary) appendFileSync(summary, `${lines(tries)}\n\n${why}\n`);
    if (bad) console.error(`::warning::${why}`);
    console.log(`bad=${bad}`);
  } else {
    console.error('node daily.mjs plan | report');
    process.exit(1);
  }
}
