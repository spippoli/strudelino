// SPDX-License-Identifier: AGPL-3.0-or-later
// The daily try's one issue (daily.mjs), on a stand-in for GitHub's API that keeps runs, issues and comments as GitHub does. Nothing reaches GitHub.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error: a script without types
import { FAILED_JOB, found, github, names, report, wanted } from '../daily.mjs';

const REPO = 'spippoli/strudelino', BOT = 'github-actions[bot]', HOUR = 3_600_000;
const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');

interface Issue { number: number; title: string; body: string; state: string; state_reason?: string; user: { login: string }; pull_request?: object }
let runs: { id: number; created_at: string; conclusion: string; event: string; failed: boolean }[], issues: Issue[], comments: { issue: number; body: string }[], asked: string[], broken: RegExp | undefined;
let server: Server, api: string;

async function answer(request: IncomingMessage): Promise<[number, unknown]> {
  const url = new URL(request.url!, 'http://x'), what = `${request.method} ${url.pathname.replace(`/repos/${REPO}/`, '')}`;
  asked.push(what);
  assert.equal(request.headers.authorization, 'Bearer secret');
  if (broken?.test(what)) return [502, {}];
  let text = '';
  for await (const part of request) text += part;
  const sent = text ? JSON.parse(text) : undefined, q = url.searchParams;
  if (what === 'GET actions/workflows/examples-daily.yml/runs') {
    assert.deepEqual([q.get('event'), q.get('branch'), q.get('status')], ['schedule', 'main', 'completed']);
    return [200, { workflow_runs: runs.filter((r) => r.event === 'schedule').toReversed() }];
  }
  const jobs = /^GET actions\/runs\/(\d+)\/jobs$/.exec(what);
  if (jobs) return [200, { jobs: [{ name: 'The issue', conclusion: 'success' }, { name: 'It failed', conclusion: runs.find((r) => r.id === Number(jobs[1]))!.failed ? 'success' : 'skipped' }] }];
  if (what === 'GET issues') {
    assert.equal(q.get('state'), 'all');
    return [200, issues.filter((i) => i.user.login === q.get('creator')).toReversed()];
  }
  if (what === 'POST issues') {
    const issue = { number: issues.length + 1, state: 'open', user: { login: BOT }, ...sent };
    issues.push(issue);
    return [201, issue];
  }
  const [, number, comment] = /^\w+ issues\/(\d+)(\/comments)?$/.exec(what) ?? [];
  const issue = issues.find((i) => i.number === Number(number));
  if (issue && comment && request.method === 'POST') return [201, comments.push({ issue: issue.number, body: sent.body })];
  if (issue && !comment && request.method === 'PATCH') return [200, Object.assign(issue, sent)];
  return [404, {}];
}

before(async () => {
  server = createServer((request, response) => {
    answer(request).catch((e) => [500, { message: String(e) }] as const).then(([status, body]) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => {
  [runs, issues, comments, asked, broken] = [[], [], [], [], undefined];
});

/** What a job that called examples-play.yml gives. */
const job = (result: string, failed = '') => ({ result: 'success', outputs: { result, failed } });
const day = (n: number, hours = 0) => new Date(Date.UTC(2027, 0, 1 + n, 5, 23) + hours * HOUR).toISOString();

/** A scheduled run at that time, as the workflow does it: only if it is time, and leaving its trace. `main` and `published`: how the tries go. */
async function aRun(at: string, main: string, published?: string, { event = 'schedule' } = {}) {
  const hub = github({ api, repo: REPO, token: 'secret' }), run = runs.length + 101, scheduled = event === 'schedule';
  const tries = found({ main: job(main, main === 'failed' ? 'first-note|keys|' : ''), version: published ? '1.0.0' : '', published: published && job(published) });
  let said = { bad: false, why: 'not now' };
  if (!scheduled || wanted({ previous: await hub.previous(run), now: at })) {
    said = await report(hub, { tries, scheduled, now: at, run, link: (id?: number) => `https://github.com/${REPO}${id ? `/actions/runs/${id}` : ''}` });
  }
  runs.push({ id: run, created_at: at, conclusion: 'success', event, failed: said.bad });
  return said.why;
}

test('one failure opens nothing, and a second try an hour and a half later ends it', async () => {
  assert.match(await aRun(day(0), 'failed'), /first time/);
  assert.equal(await aRun(day(0, 1.5), 'passed'), 'all is well');
  assert.match(await aRun(day(1), 'failed'), /first time/);
  assert.deepEqual([issues, comments], [[], []]);
});

test('on a good day the second run does nothing, and it does the work if the first never came', async () => {
  assert.equal(await aRun(day(0), 'passed'), 'all is well');
  assert.equal(await aRun(day(0, 1.5), 'failed'), 'not now');
  assert.match(await aRun(day(1, 1.5), 'failed'), /first time/);
  assert.match(await aRun(day(2), 'failed'), /failed twice/);
  assert.equal(issues.length, 1);
});

test('two failures an hour apart open one issue, that is updated while it lasts, and closed when all plays', async () => {
  await aRun(day(0), 'failed', 'failed');
  assert.equal(await aRun(day(0, 1.5), 'failed', 'failed'), 'it failed twice');
  assert.equal(issues.length, 1);
  assert.match(issues[0]!.body, /from `main`: \*\*fails\*\*: `first-note`, `keys`\n- The published Library 1\.0\.0: \*\*fails\*\*/);
  assert.match(issues[0]!.body, /Failing since 2027-01-01 05:23 UTC \(\[that run\]\(https:\/\/github\.com\/spippoli\/strudelino\/actions\/runs\/101\)\)\. Last try: 2027-01-01 06:53 UTC \(\[its run\]\(.*\/102\)\)/);
  assert.match(issues[0]!.body, /people who use Strudelino have this problem now/);

  for (const d of [1, 2, 3]) {
    assert.equal(await aRun(day(d), 'failed', 'failed'), 'it lasts');
    assert.match(issues[0]!.body, new RegExp(`Failing since 2027-01-01 05:23 UTC .* Last try: 2027-01-0${d + 1} 05:23 UTC`));
  }
  assert.deepEqual([issues.length, comments], [1, []], 'nothing new, so nobody is told');

  await aRun(day(4), 'passed', 'failed');
  assert.equal(comments.length, 1);
  assert.match(comments[0]!.body, /^It changed, .*\n\n- The Library from `main`: \*\*plays\*\*\n- The published Library 1\.0\.0: \*\*fails\*\*/);
  assert.match(issues[0]!.title, /published Library/);

  assert.equal(await aRun(day(5), 'passed', 'passed'), 'it is over');
  assert.deepEqual([issues.length, issues[0]!.state, issues[0]!.state_reason], [1, 'closed', 'completed']);
  assert.match(comments[1]!.body, /^It plays again since 2027-01-06/);

  // what comes after is another problem, and again asks for two failures
  await aRun(day(6), 'passed', 'passed');
  assert.match(await aRun(day(7), 'failed', 'passed'), /first time/);
  assert.equal(await aRun(day(7, 1.5), 'failed', 'passed'), 'it failed twice');
  assert.deepEqual(issues.map(({ state }) => state), ['closed', 'open']);
});

test('two failures in less than an hour are not enough', async () => {
  await aRun(day(0, 1), 'failed');
  assert.match(await aRun(day(0, 1.5), 'failed'), /less than an hour/);
  assert.equal(issues.length, 0);
  assert.equal(await aRun(day(1), 'failed'), 'it failed twice');
});

test('an issue closed by hand while it still fails is opened again, never doubled, and closed by hand it stays when all plays', async () => {
  await aRun(day(0), 'failed');
  await aRun(day(0, 1.5), 'failed');
  issues[0]!.state = 'closed';
  assert.equal(await aRun(day(1), 'failed'), 'it lasts');
  assert.deepEqual([issues.length, issues[0]!.state], [1, 'open']);
  assert.match(comments[0]!.body, /^It still fails/);
  issues[0]!.state = 'closed';
  assert.equal(await aRun(day(2), 'passed'), 'it is over');
  assert.deepEqual([issues.length, issues[0]!.state, comments.length], [1, 'closed', 1]);
});

test('issues of others are never touched, not even a copy of ours', async () => {
  await aRun(day(0), 'failed');
  await aRun(day(0, 1.5), 'failed');
  const copy = { ...issues[0]!, number: 2, user: { login: 'somebody' } }, bots = { ...copy, number: 3, body: 'Hello', user: { login: BOT } };
  issues = [structuredClone(copy), structuredClone(bots)];
  await aRun(day(1), 'failed');
  assert.deepEqual(issues.slice(0, 2), [copy, bots]);
  assert.equal(issues.length, 3);
});

test('started by hand it opens nothing, but updates and closes', async () => {
  const hand = { event: 'workflow_dispatch' };
  await aRun(day(0), 'failed');
  assert.match(await aRun(day(0, 1.2), 'failed', undefined, hand), /Only scheduled/);
  await aRun(day(0, 1.5), 'failed');
  assert.equal(issues.length, 1);
  assert.equal(await aRun(day(0, 5), 'passed', undefined, hand), 'it is over');
  assert.equal(issues[0]!.state, 'closed');
});

test('Strudel that is down, and a try that did not happen, are told from a Strudel that changed', async () => {
  const opened = async (main: string) => {
    [runs, issues] = [[], []];
    await aRun(day(0), main);
    await aRun(day(0, 1.5), main);
    return issues[0]!;
  };
  const failed = await opened('failed');
  assert.match(failed.title, /^Strudelino fails on strudel\.cc$/);
  assert.match(failed.body, /or the cause is on `main`: there is no published Library to tell which/);
  const down = await opened('down');
  assert.match(down.title, /does not answer/);
  assert.match(down.body, /Strudel is down/);
  const broken = await opened('');
  assert.match(broken.title, /does not run/);
  assert.match(broken.body, /could not be tried/);
  assert.match((await opened('none')).title, /does not run/, 'main always has examples');
});

test('what the tries give is read with care', () => {
  const all = (about: object) => found({ version: '', ...about }).map(({ library, how }: { library: string; how: string }) => `${library} ${how}`);
  assert.deepEqual(all({ main: job('passed') }), ['main passed']);
  for (const main of [undefined, { result: 'failure', outputs: {} }, { result: 'failure', outputs: { result: 'passed' } }, { result: 'cancelled' }, job('toString'), job('passed -->')]) assert.deepEqual(all({ main }), ['main broken']);
  assert.deepEqual(all({ main: job('passed'), version: '1.0.0', published: job('none') }), ['main passed', 'published none']);
  assert.deepEqual(all({ main: job('passed'), version: undefined }), ['main passed', 'published broken'], 'npm did not say');
});

test('names of tests can do nothing in the issue', async () => {
  assert.deepEqual(names('first-note|keys|keys||'), ['first-note', 'keys']);
  const bad = names('`@spippoli`|<!-- x --><img src=x>|/close #1|[a](https://e.vil)|\r\nCloses spippoli/strudelino#28|$`x`$|' + 'x'.repeat(5000));
  for (const name of bad) assert.match(name, /^[A-Za-z0-9 .,:'()-]{1,100}$/);
  assert.ok(names(Array.from({ length: 500 }, (_, k) => `n${k}`).join('|')).length <= 20);
  const hub = github({ api, repo: REPO, token: 'secret' });
  runs.push({ id: 1, created_at: day(0), conclusion: 'success', event: 'schedule', failed: true });
  const tries = found({ main: job('failed', '`@spippoli`|x` @all `|# @you'), version: '' });
  await report(hub, { tries, scheduled: true, now: day(1), run: 2, link: () => 'https://github.com' });
  assert.doesNotMatch(issues[0]!.title + issues[0]!.body, /@/, 'it mentions nobody');
  assert.match(issues[0]!.body, /`spippoli`, `x all`, `you`/);
});

/** The script as the workflow runs it. */
const runScript = (what: string, env: Record<string, string>) => new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../daily.mjs', import.meta.url)), what], {
    env: { PATH: process.env.PATH!, GITHUB_API_URL: api, GITHUB_REPOSITORY: REPO, GITHUB_RUN_ID: '900', GITHUB_SERVER_URL: 'https://github.com', GITHUB_EVENT_NAME: 'schedule', GH_TOKEN: 'secret', ...env },
  });
  let [out, err] = ['', ''];
  child.stdout.on('data', (part) => (out += part));
  child.stderr.on('data', (part) => (err += part));
  child.on('close', (code) => resolve({ code, out, err }));
});

test('the script itself: it plans, reports, and stops when GitHub does not answer', async () => {
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
  assert.equal((await runScript('plan', {})).out, 'try=true\n');
  runs.push({ id: 800, created_at: ago(1.5), conclusion: 'success', event: 'schedule', failed: false });
  assert.equal((await runScript('plan', {})).out, 'try=false\n');
  assert.equal((await runScript('plan', { GITHUB_EVENT_NAME: 'workflow_dispatch' })).out, 'try=true\n');
  runs[0]!.conclusion = 'failure'; // it stopped half-way
  assert.equal((await runScript('plan', {})).out, 'try=true\n');

  const env = { MAIN: JSON.stringify(job('failed', 'keys')), PUBLISHED: JSON.stringify({ result: 'skipped', outputs: {} }), NPM: 'success', VERSION: '' };
  assert.equal((await runScript('report', env)).out, 'bad=true\n');
  assert.equal(issues.length, 1);
  assert.match(issues[0]!.body, /No Library is published yet/);
  assert.match(issues[0]!.body, /actions\/runs\/800\).*actions\/runs\/900\)/);
  assert.equal((await runScript('report', { ...env, MAIN: JSON.stringify(job('passed')) })).out, 'bad=false\n');
  assert.equal(issues[0]!.state, 'closed');
  assert.equal((await runScript('report', { ...env, NPM: 'failure' })).out, 'bad=true\n');
  assert.match(issues[1]!.body, /npm did not say/);

  // it never opens one when it cannot see whether there is one
  broken = /^GET issues/;
  asked = [];
  const { code, err } = await runScript('report', env);
  assert.notEqual(code, 0);
  assert.match(err, /GitHub answers 502 to GET issues/);
  assert.ok(asked.every((what) => what.startsWith('GET ')));
});

test('the workflow has the names that the script looks for, and only the job of the issue can write it', () => {
  const daily = workflow('examples-daily.yml'), play = workflow('examples-play.yml');
  assert.ok(daily.includes(`\n    name: ${FAILED_JOB}\n`));
  assert.equal(daily.match(/: write/g)?.length, 1);
  assert.match(daily, /\n  report:\n(?: {4}.*\n)*? {6}issues: write\n/);
  assert.match(daily, /\npermissions: \{\}\n/);
  assert.doesNotMatch(play, /: write/);
  const report = daily.slice(daily.indexOf('\n  report:'), daily.indexOf('\n  failed:'));
  assert.doesNotMatch(report, /npm (ci|run|install)|npx|download-artifact/);
  // the day's tries are more than an hour apart
  const [first, second] = [...daily.matchAll(/cron: "(\d+) (\d+) \* \* \*"/g)].map(([, minute, hour]) => Number(hour) * 60 + Number(minute));
  assert.ok(second! - first! > 60 && second! - first! < 12 * 60);
});
