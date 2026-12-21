// SPDX-License-Identifier: AGPL-3.0-or-later
// After a publication: the live https://strudel.cc loads this version of the Library from jsDelivr, and from unpkg.com
// as its replacement, with the line users write, and both give exactly the file built here. Run it from the commit
// that was published. Needs the network and Chrome; builds the Library first. It also makes jsDelivr keep the file.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { openStrudel } from './strudel-page.ts';

const DIR = new URL('..', import.meta.url);
const { name, version } = JSON.parse(readFileSync(new URL('package.json', DIR), 'utf8'));
const NO_DEVICE = /^\[lino\] No Device is connected/;
const ADDRESSES = [`https://cdn.jsdelivr.net/npm/${name}@${version}`, `https://unpkg.com/${name}@${version}`];

let built: Buffer;
let browser: Browser;
before(async () => {
  execFileSync('npm', ['run', 'build', '--silent'], { cwd: DIR });
  built = readFileSync(new URL('dist/strudelino.min.js', DIR));
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

for (const address of ADDRESSES) {
  test(`${address} gives the build, and loads the Library on strudel.cc`, async () => {
    const response = await fetch(address);
    assert.equal(response.status, 200, `${address} answers ${response.status}`);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.ok(built.equals(Buffer.from(await response.arrayBuffer())), `${response.url} is not the local build`);

    const s = await openStrudel(browser, undefined, 'jsDelivr'); // this version is the newest: nothing to say
    const received: Promise<Buffer>[] = [];
    s.page.on('response', (r) => {
      const url = r.url();
      if (url.startsWith(address) && !url.endsWith('.map') && r.status() === 200) received.push(r.body());
    });
    await s.evaluate(`await import('${address}')\nnote("a1 a2").s("sawtooth").lino()`);
    assert.equal(await s.evalError(), undefined);
    const messages = await s.lino();
    assert.equal(messages.length, 1, messages.join('\n'));
    assert.match(messages[0]!, NO_DEVICE);
    assert.ok(received.length > 0, `the page did not fetch ${address} itself`);
    for (const body of await Promise.all(received)) assert.ok(built.equals(body), 'the page received another file');
    assert.deepEqual(s.errors, []);
  });
}
