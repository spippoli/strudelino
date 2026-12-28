// SPDX-License-Identifier: AGPL-3.0-or-later
// Every page in Chrome: with nothing published, with only one of the two, and with both. In light and dark, on a computer and on a phone.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { BUTTONS, DRUMS, KEYS, KNOBS, LEFT, OCTAVES } from '../panel.ts';
import { BUTTONS as SENT, ENCODERS } from '../../library/src/front.ts';
import { asVersion, buildSite, look, LOOKS, serve } from './site.ts';

const VERSION = '1.0.0-beta.2';
const PAGES = [['Start', ''], ['Install', 'install/'], ['Play', 'play/'], ['Reference', 'reference/'], ['Examples', 'examples/'], ['Problems', 'problems/']] as const;

let browser: Browser;
const sites: Record<string, Awaited<ReturnType<typeof serve>>> = {};
before(async () => {
  const { file } = asVersion('FM-1_5466000200');
  browser = await chromium.launch({ channel: 'chrome' });
  for (const [name, firmware, library] of [['nothing'], ['firmware', file], ['library', undefined, VERSION], ['both', file, VERSION]] as const) sites[name] = await serve(buildSite(`pages-${name}`, firmware, library));
});
after(async () => {
  await browser.close();
  for (const site of Object.values(sites)) site.close();
});

/** Opens a page of a site, and checks that nothing went wrong and that no outside host was asked. */
async function on(site: string, path: string, check: (page: Page) => Promise<void>, options: Parameters<Browser['newContext']>[0] = {}) {
  const context = await browser.newContext(options), page = await context.newPage();
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => asked.push(r.url()));
  try {
    await page.goto(sites[site]!.address + path, { waitUntil: 'networkidle' });
    await check(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(asked.filter((url) => !url.startsWith(sites[site]!.address)), [], 'asked an outside host');
  } finally {
    await context.close();
  }
}
const words = (page: Page) => page.locator('main').innerText();

describe('what Start says', () => {
  test('with nothing published: so, and no line to paste', () => on('nothing', '', async (page) => {
    const text = await words(page);
    assert.match(text, /Nothing is published yet/);
    assert.doesNotMatch(await page.content(), /await import|\.lino\(\)|jsdelivr|strudel\.cc\/#/);
    assert.equal(await page.locator('main a[href*="install"]').count(), 0, 'sends someone to install nothing');
    assert.equal(await page.getByRole('link', { name: 'its own tutorial' }).getAttribute('href'), 'https://strudel.cc/workshop/getting-started/');
  }));

  test('with both: the install, then the line with the exact version, and a link that opens it', () => on('both', '', async (page) => {
    const text = await words(page);
    assert.doesNotMatch(text, /not published|Nothing is published/);
    const line = `await import('https://cdn.jsdelivr.net/npm/strudelino@${VERSION}')`;
    const code = (await page.locator('.strudel code').textContent())!;
    assert.ok(code.startsWith(`${line}\n`));
    const link = (await page.getByRole('link', { name: 'Open in Strudel' }).getAttribute('href'))!;
    assert.equal(Buffer.from(decodeURIComponent(link.split('#')[1]!), 'base64').toString(), `${code}\n`);
    assert.ok(text.indexOf('Install the firmware') < text.indexOf(line));
    await page.getByRole('link', { name: 'Install the firmware' }).click();
    assert.equal(page.url(), `${sites.both!.address}install/`);
  }));

  test('with only the firmware: no line', () => on('firmware', '', async (page) => {
    assert.match(await words(page), /Install the firmware.*The line for Strudel is not published yet/s);
    assert.doesNotMatch(await page.content(), /await import|jsdelivr|strudel\.cc\/#/);
  }));

  test('with only the Library: the line, and that the firmware is missing', () => on('library', '', async (page) => {
    assert.match(await words(page), /The firmware is not published yet.*strudelino@1\.0\.0-beta\.2/s);
    assert.equal(await page.locator('main a[href*="install"]').count(), 0);
  }));
});

describe('Examples', { concurrency: 4 }, () => {
  const folder = new URL('../examples/', import.meta.url);
  const files = readdirSync(folder).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, folder), 'utf8'));
  const line = `await import('https://cdn.jsdelivr.net/npm/strudelino@${VERSION}')\n`;

  test('each is a file with a title for Strudel, by Strudelino, under CC0, whose text is next to them and on the page', () => on('both', 'examples/', async (page) => {
    const titles = files.map((code) => /^\/\/ @title (.+) @by Strudelino @license CC0-1\.0\n/.exec(code)?.[1]);
    assert.ok(titles.length >= 4 && titles.every(Boolean), String(titles));
    assert.equal(new Set(titles).size, titles.length);
    const licence = await page.getByRole('link', { name: 'CC0' }).evaluate((a) => (a as HTMLAnchorElement).href);
    assert.equal(await (await page.request.get(licence)).text(), readFileSync(new URL('LICENSE', folder), 'utf8'));
  }));

  test('with a version of the Library: every file, with that version and a link that opens it', () => on('both', 'examples/', async (page) => {
    assert.doesNotMatch(await words(page), /not published/);
    const shown = await page.locator('.strudel').evaluateAll((all) => all.map((e) => ({ code: `${e.querySelector('code')!.textContent}\n`, link: e.querySelector('a')!.href, name: e.querySelector('a')!.textContent })));
    for (const { code, link, name } of shown) {
      assert.equal(Buffer.from(decodeURIComponent(link.split('#')[1]!), 'base64').toString(), code);
      assert.equal(name, `Open in Strudel: ${/@title (.+) @by/.exec(code)![1]}`);
    }
    assert.deepEqual(shown.map(({ code }) => code).sort(), files.map((code) => code.replace('{{LIBRARY}}', VERSION)).sort());
    assert.ok(shown.every(({ code }) => code.includes(line)));
  }));

  test('what the tables say that each knob moves is what the code has', () => on('both', 'examples/', async (page) => {
    const parts = (await page.locator('main').innerHTML()).split('<h3').slice(1);
    let tables = 0;
    for (const part of parts) {
      const said = [...part.matchAll(/<td>KNOB (\d)<\/td>\s*<td><code>(\w+)<\/code><\/td>/g)].map(([, knob, control]) => `${knob} ${control}`);
      const code = part.split('</pre>')[0]!;
      assert.deepEqual(said, [...code.matchAll(/\.(\w+)\(slider\(/g)].map(([, control], k) => `${k + 1} ${control}`), code.slice(0, 200));
      tables += said.length ? 1 : 0;
    }
    assert.ok(tables >= 5);
  }));

  test('on a phone a long line of code scrolls, with the keyboard too, and none is broken', () => on('both', 'examples/', async (page) => {
    const long = page.locator('pre', { hasText: '@title Techno' });
    assert.ok(await long.evaluate((pre) => pre.scrollWidth > pre.clientWidth + 100));
    const lines = await long.evaluate((pre) => [pre.textContent!.split('\n').length, (pre.firstElementChild as HTMLElement).getBoundingClientRect().height / parseFloat(getComputedStyle(pre).lineHeight)]);
    assert.ok(Math.abs(lines[0]! - lines[1]!) < 1.5, `${lines[0]} lines take the room of ${lines[1]}`);
    await long.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement!.scrollLeft > 50);
    assert.equal(await page.evaluate(() => scrollX), 0, 'the page itself stays');
  }, { viewport: { width: 320, height: 640 } }));

  test('with only the Library: the links, and that the firmware is missing', () => on('library', 'examples/', async (page) => {
    assert.match(await words(page), /The firmware is not published yet/);
    assert.equal(await page.getByRole('link', { name: 'Open in Strudel' }).count(), files.length);
    assert.equal(await page.locator('main a[href*="install"]').count(), 0);
  }));

  for (const site of ['nothing', 'firmware'])
    test(`with no Library, ${site} published: the same code without the line that would not work, and why there is no link`, () => on(site, 'examples/', async (page) => {
      assert.match(await words(page), /There are no links to open them yet.*is not published/s);
      assert.doesNotMatch(await page.content(), /await import|jsdelivr|strudel\.cc\/#/);
      const shown = await page.locator('pre code').allTextContents();
      assert.deepEqual(shown.map((code) => `${code}\n`).sort(), files.map((code) => code.replace(/await import.*\n/, '')).sort());
    }));
});

// What it says is checked with the Library: library/tests/reference.test.ts.
describe('Reference', { concurrency: 4 }, () => {
  const line = `await import('https://cdn.jsdelivr.net/npm/strudelino@${VERSION}')\n`;

  test('with a version of the Library: whole code opens with the line that loads it, and each link says which it is', () => on('both', 'reference/', async (page) => {
    assert.doesNotMatch(await words(page), /not published|Nothing is published/);
    const shown = await page.locator('.strudel').evaluateAll((all) => all.map((e) => ({ code: `${e.querySelector('code')!.textContent}\n`, link: e.querySelector('a')!.href, name: e.querySelector('a')!.textContent! })));
    assert.ok(shown.length > 17, `${shown.length} links`);
    for (const { code, link } of shown) assert.equal(Buffer.from(decodeURIComponent(link.split('#')[1]!), 'base64').toString(), line + code);
    assert.equal(new Set(shown.map(({ name }) => name)).size, shown.length, 'two links have the same name');
    assert.ok(shown.some(({ name }) => name === 'Open in Strudel: Techno line'));
  }));

  for (const site of ['nothing', 'firmware'])
    test(`with no Library, ${site} published: it says so, and has the code without links`, () => on(site, 'reference/', async (page) => {
      assert.match(await words(page), site === 'nothing' ? /Nothing is published yet/ : /connects Strudel to the FM-1 is not published yet/);
      assert.doesNotMatch(await page.content(), /await import|jsdelivr|strudel\.cc\/#/);
      assert.match(await words(page), /setcpm\(134\/4\)/);
    }));

  test('with only the Library: that the firmware is missing', () => on('library', 'reference/', async (page) => {
    assert.match(await words(page), /The firmware is not published yet/);
  }));

  test('on a phone the big table scrolls, with the keyboard too, and the name of the control stays in sight', () => on('both', 'reference/', async (page) => {
    const table = page.getByRole('group', { name: 'Table: Every control' }), name = table.locator('td').first();
    assert.ok(await table.evaluate((e) => e.scrollWidth > e.clientWidth + 100));
    const before = (await name.boundingBox())!.x;
    await table.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement!.scrollLeft > 50);
    assert.equal((await name.boundingBox())!.x, before);
    assert.equal(await page.evaluate(() => scrollX), 0, 'the page itself stays');
  }, { viewport: { width: 320, height: 640 } }));
});

// What it says is checked with the Library (library/tests/play.test.ts) and the firmware (firmware/tests/test_play.py).
describe('Play', { concurrency: 4 }, () => {
  const names = [...LEFT, ...OCTAVES, ...KNOBS.map((name) => [name, 'your sliders']), ...BUTTONS] as [string, string][];

  test('the drawing has every control once, with what it does as the table has it', () => on('both', 'play/', async (page) => {
    assert.deepEqual(names.map(([name]) => name).sort(), ['MASTER', ...ENCODERS, ...SENT].sort());
    assert.deepEqual([KEYS.length, KEYS[0], KEYS.at(-1), KEYS.filter((note) => note === 'C').length], [27, 'F', 'G', 2]);
    const drawn = await page.locator('.panel text').allTextContents();
    for (const [name] of names) assert.equal(drawn.filter((words) => words === name).length, 1, name);
    assert.deepEqual(drawn.filter((words) => (DRUMS as readonly string[]).includes(words)), [...DRUMS]);
    assert.deepEqual(BUTTONS.slice(0, 6).map(([, does]) => does), [1, 2, 3, 4, 5, 6].map((k) => `mute ${k}`));

    const rows = await page.locator('main table').first().locator('tbody tr').evaluateAll((all) => all.map((row) => [...row.children].map((cell) => cell.textContent!)));
    const said = new Map(rows.flatMap(([controls, does]) => controls!.split(', ').map((name) => [name, does!] as const)));
    assert.deepEqual([...said.keys()], [...names.map(([name]) => name), 'Keys'].sort((a, b) => [...said.keys()].indexOf(a) - [...said.keys()].indexOf(b)));
    for (const [name, does] of names) assert.equal(does === 'nothing', said.get(name) === 'nothing', name);
    // for who does not see it: where each one is
    const words = (await page.getByRole('img', { name: /^The panel of the FM-1/ }).getAttribute('aria-label'))!;
    const places = names.filter(([name]) => !name.startsWith('KNOB')).map(([name]) => words.search(new RegExp(`(?<![A-Z])${name.replace('+', '\\+')}(?![A-Z])`)));
    assert.ok(places.every((at, k) => at > (places[k - 1] ?? 0)), `not in the order of the FM-1: ${places}`);
    assert.match(words, /KNOB 1 to KNOB 4.*27 keys/);
  }));

  for (const [device, viewport, least] of [['a computer', { width: 1280, height: 800 }, 14], ['a small window', { width: 900, height: 700 }, 12], ['a phone', { width: 320, height: 640 }, 10]] as const)
    test(`on ${device} the words of the drawing can be read, and stay in their shapes`, () => on('both', 'play/', async (page) => {
      const { small, out } = await page.locator('.panel').evaluate((panel) => {
        const all = [...panel.querySelectorAll('text')];
        return {
          small: Math.min(...all.map((text) => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a)),
          out: all.filter((text) => {
            const around = (text.parentElement!.querySelector(':scope > .key') && text.parentElement!.localName === 'g' ? text.parentElement!.querySelector('.key')! : text.ownerSVGElement!).getBoundingClientRect(), own = text.getBoundingClientRect();
            return own.left < around.left || own.right > around.right || own.top < around.top - 1 || own.bottom > around.bottom + 1;
          }).map((text) => text.textContent),
        };
      });
      assert.ok(small >= least, `${small} pixels`);
      assert.deepEqual(out, []);
    }, { viewport }));

  for (const site of ['nothing', 'firmware'])
    test(`with no Library, ${site} published: it says so, and has the code without links`, () => on(site, 'play/', async (page) => {
      assert.match(await words(page), site === 'nothing' ? /Nothing is published yet/ : /connects Strudel to the FM-1 is not published yet/);
      assert.doesNotMatch(await page.content(), /await import|jsdelivr|strudel\.cc\/#/);
    }));

  test('with a version of the Library: a link opens the first pattern with the line that loads it', () => on('both', 'play/', async (page) => {
    assert.doesNotMatch(await words(page), /not published|Nothing is published/);
    const link = (await page.locator('.strudel a', { hasText: 'Open in Strudel: Hands on' }).getAttribute('href'))!;
    assert.ok(Buffer.from(decodeURIComponent(link.split('#')[1]!), 'base64').toString().startsWith(`await import('https://cdn.jsdelivr.net/npm/strudelino@${VERSION}')\nbass: `));
  }));
});

// Its messages are compared with the Library's in library/tests/problems.test.ts, and what it says of a crash with the firmware's in report.test.ts.
describe('Problems', { concurrency: 4 }, () => {
  test('begins with the FM-1 that is silent, and each cause of the first table has something to do', () => on('both', 'problems/', async (page) => {
    assert.equal(await page.locator('.text h2').first().textContent(), 'The FM-1 is silent');
    const rows = await page.locator('main table').first().locator('tbody tr').evaluateAll((all) => all.map((row) => row.lastElementChild!.textContent!.trim()));
    assert.ok(rows.length > 11 && rows.every((does) => does.length >= 10), String(rows));
    assert.doesNotMatch(await words(page), /not published|Nothing is published/);
    assert.match(await words(page), new RegExp(`https://unpkg\\.com/strudelino@${VERSION.replaceAll('.', '\\.')}'`));
  }));

  test('the limits of the spec (section 8), and what nobody has tried', () => on('both', 'problems/', async (page) => {
    const [limits, untried] = await page.evaluate(() => ['known-limits', 'not-tried-yet'].map((id) => {
      let text = '';
      for (let at = document.getElementById(id)!.nextElementSibling; at && !/^H[23]$/.test(at.tagName); at = at.nextElementSibling) text += at.textContent;
      return text;
    }));
    for (const what of [/half of the published patterns.*gm_.*piano/, /One core is a reduced mode/, /\.midi\(\), drum patterns without note are silent.*a note can hang/, /browser's own sound is not in the USB recording/,
      /PLAY needs one click on the page first/, /lino\.latencyMs\(\) is to be removed before you share/]) assert.match(limits!, what);
    for (const what of [/0x856014/, /Windows and macOS/, /Edge/, /Bluetooth/, /USB sound cards/]) assert.match(untried!, what);
  }));

  for (const site of ['nothing', 'firmware'])
    test(`with no Library, ${site} published: it says so, and gives no address of a version`, () => on(site, 'problems/', async (page) => {
      assert.match(await words(page), site === 'nothing' ? /Nothing is published yet/ : /connects Strudel to the FM-1 is not published yet/);
      assert.doesNotMatch(await page.content(), /unpkg|strudelino@\d|strudel\.cc\/#/);
    }));

  test('the crash report is one click away, on the page that reads it', () => on('both', 'problems/', async (page) => {
    await page.getByRole('link', { name: 'Read the crash report' }).click();
    assert.ok(await page.getByRole('button', { name: 'Read the crash report' }).isVisible());
    await page.getByRole('link', { name: 'report the problem' }).click();
    assert.equal(page.url(), `${sites.both!.address}problems/#report-a-problem`);
  }));
});

describe('every page', { concurrency: 4 }, () => {
  for (const [name, path] of PAGES) {
    test(`${name}: the navigation has the pages that exist, and says which one this is`, () => on('both', path, async (page) => {
      const links = page.getByRole('navigation', { name: 'Strudelino' }).getByRole('link');
      assert.deepEqual(await links.allTextContents(), PAGES.map(([n]) => n));
      assert.equal(await page.locator('nav [aria-current="page"]').textContent(), name);
      for (const [other, to] of PAGES) {
        await links.filter({ hasText: other }).click();
        assert.equal(page.url(), sites.both!.address + to);
      }
    }));

    test(`${name}: on a small phone every page of the navigation is there, whole, and tall enough for a finger`, () => on('both', path, async (page) => {
      const boxes = await page.getByRole('navigation', { name: 'Strudelino' }).getByRole('link').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().toJSON() as DOMRect));
      assert.equal(boxes.length, PAGES.length);
      for (const [k, box] of boxes.entries()) {
        assert.ok(box.left >= 0 && box.right <= 320 && box.height >= 44, `${PAGES[k]![0]}: ${JSON.stringify(box)}`);
        for (const other of boxes.slice(k + 1)) assert.ok(box.right <= other.left || box.bottom <= other.top, `${PAGES[k]![0]} is under another`);
      }
    }, { viewport: { width: 320, height: 640 } }));

    test(`${name}: no key is told by its colour, as the FM-1's 27 are all of one`, () => on('both', path, async (page) => {
      const said = [await words(page), ...await page.locator('[aria-label], [alt]').evaluateAll((all) => all.map((at) => at.getAttribute('aria-label') ?? at.getAttribute('alt')!))].join('\n');
      assert.doesNotMatch(said, /\b(white|black) (keys?|ones?)\b/i);
    }));

    test(`${name}: experimental comes before any way to the install`, () => on('both', path, async (page) => {
      assert.ok(await page.evaluate(() => {
        const said = document.querySelector('.experimental')!, link = document.querySelector('a[href*="install"], a[aria-current][href="./"], #go')!;
        return /experimental/.test(said.textContent!) && said.checkVisibility() && !!(said.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING);
      }));
    }));

    test(`${name}: with the keyboard`, () => on('both', path, async (page) => {
      const focused = () => page.evaluate(() => document.activeElement!.textContent!.trim());
      await page.keyboard.press('Tab');
      assert.equal(await focused(), 'Skip to the content');
      assert.ok(await page.evaluate(() => document.activeElement!.getBoundingClientRect().top >= 0), 'the link that skips cannot be seen');
      await page.keyboard.press('Tab');
      assert.equal(await focused(), 'Start');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => document.querySelector('main')!.contains(document.activeElement)), 'it skips to somewhere else');
    }));

  }
});

// As it opens. What the scripts of the install page and of the self-test draw after that is in install.test.ts and self-test.test.ts.
describe('for everyone', { concurrency: 4 }, () => {
  for (const [name, path] of [...PAGES, ['Self-test', 'self-test/']] as const) {
    for (const site of ['nothing', 'both']) for (const [how, options] of LOOKS) test(`${name}, ${site} published, ${how}`, () => on(site, path, look, options));

    test(`${name}: at a zoom of 200 %`, () => on('both', path, look, { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 }));

    test(`${name}: the Tab key goes through all of it, in its order, and shows where it is`, () => on('both', path, async (page) => {
      const all = await page.evaluate(() => {
        const stops = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex="0"]')].filter((e) => e.checkVisibility() && !(e as HTMLButtonElement).disabled);
        stops.forEach((e, k) => (e.dataset.stop = String(k)));
        return stops.length;
      });
      assert.ok(all > 8);
      for (let k = 0; k < all; k++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => {
          const e = document.activeElement as HTMLElement, box = e.getBoundingClientRect();
          const lines = [getComputedStyle(e), getComputedStyle(e, '::after')].map((s) => (s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth)));
          return { stop: Number(e.dataset.stop), line: Math.max(...lines), seen: box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth, words: e.outerHTML.slice(0, 100) };
        });
        assert.ok(at.stop === k && at.line >= 2 && at.seen, `stop ${k}: ${JSON.stringify(at)}`);
      }
    }));

    test(`${name}: a link says where it leads without the words around it, and the same words lead to the same place`, () => on('both', path, async (page) => {
      const links = await page.locator('a[href]').evaluateAll((all) => all.map((a) => ({ words: a.textContent!.trim().replace(/\s+/g, ' ').toLowerCase(), to: (a as HTMLAnchorElement).href })));
      const places = new Map<string, string>();
      for (const { words, to } of links) {
        assert.doesNotMatch(words, /^(|here|this|more|link|read more|this page|click here)$/, to);
        assert.equal(places.get(words) ?? to, to, `"${words}" leads to two places`);
        places.set(words, to);
      }
    }));
  }

  test('nothing moves by itself, so there is nothing to turn off for who asks for less motion', () => {
    const files = readdirSync(new URL('../src/', import.meta.url)).map((file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')).join('\n');
    assert.doesNotMatch(files, /@keyframes|\banimation\b|\btransition\b|behavior: '?smooth/);
  });
});
