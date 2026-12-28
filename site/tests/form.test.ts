// SPDX-License-Identifier: AGPL-3.0-or-later
// The "Beta report" form by GitHub's rules for issue forms (https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema):
// GitHub shows a form with a mistake as no form at all. And that the pages lead to it.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const root = new URL('../../', import.meta.url), folder = new URL('.github/ISSUE_TEMPLATE/', root);
const text = readFileSync(new URL('beta-report.yml', folder), 'utf8'), form = parse(text);

/** For each kind of field: what it must have, and what it may, in `attributes` and in `validations`. */
const KINDS: Record<string, { must: string[]; may: string[]; validations: string[] }> = {
  markdown: { must: ['value'], may: [], validations: [] },
  textarea: { must: ['label'], may: ['description', 'placeholder', 'value', 'render'], validations: ['required'] },
  input: { must: ['label'], may: ['description', 'placeholder', 'value'], validations: ['required'] },
  dropdown: { must: ['label', 'options'], may: ['description', 'multiple', 'default'], validations: ['required'] },
  checkboxes: { must: ['label', 'options'], may: ['description'], validations: [] },
};
const only = (what: object, keys: string[], where: string) => assert.deepEqual(Object.keys(what).filter((key) => !keys.includes(key)), [], `${where}: unknown`);

test('the form has what GitHub asks for, and nothing that it does not know', () => {
  only(form, ['name', 'description', 'body', 'title', 'labels', 'assignees', 'projects', 'type'], 'the form');
  for (const key of ['name', 'description', 'title']) assert.ok(typeof form[key] === 'string' && form[key], key);
  assert.ok(Array.isArray(form.body) && form.body.some(({ type }: any) => type !== 'markdown'), 'nothing to fill in');
  const ids: string[] = [], labels: string[] = [];
  for (const [k, field] of form.body.entries()) {
    const where = `field ${k + 1}, ${field.id ?? field.type}`, kind = KINDS[field.type];
    assert.ok(kind, `${where}: no such type`);
    only(field, ['type', 'attributes', ...(field.type === 'markdown' ? [] : ['id', 'validations'])], where);
    only(field.attributes, [...kind.must, ...kind.may], where);
    only(field.validations ?? {}, kind.validations, where);
    for (const key of kind.must) assert.ok(field.attributes[key]?.length, `${where}: no ${key}`);
    for (const key of ['label', 'description', 'value', 'render']) assert.ok(['string', 'undefined'].includes(typeof field.attributes[key]), `${where}: ${key} is not text`);
    assert.ok(['boolean', 'undefined'].includes(typeof field.validations?.required), `${where}: required`);
    if (field.type === 'markdown') continue;
    assert.match(field.id, /^[A-Za-z0-9_-]+$/, where);
    ids.push(field.id);
    labels.push(field.attributes.label);
    // (a Yes or a No without quotes is not text in YAML, and "None" is GitHub's own)
    if (field.type === 'dropdown') {
      const { options } = field.attributes;
      assert.ok(options.every((option: unknown) => typeof option === 'string' && option !== 'None'), where);
      assert.equal(new Set(options).size, options.length, `${where}: an option twice`);
    }
  }
  assert.equal(new Set(ids).size, ids.length, 'an id twice');
  assert.equal(new Set(labels).size, labels.length, 'a label twice');
});

test('it says that it is public, and asks for the report as plain text', () => {
  assert.match(form.body[0].attributes.value, /public.*leave out your name.*serial numbers/s);
  const report = form.body.find(({ id }: any) => id === 'report');
  assert.deepEqual([report.attributes.render, report.validations.required], ['text', true]);
});

test('plain issues stay, and every link to a form is to one that exists', () => {
  const config = new URL('config.yml', folder);
  if (existsSync(config)) assert.notEqual(parse(readFileSync(config, 'utf8')).blank_issues_enabled, false);
  const files = ['pages/', 'src/'].flatMap((dir) => readdirSync(new URL(`../${dir}`, import.meta.url)).map((file) => new URL(`../${dir}${file}`, import.meta.url)));
  const links = files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/issues\/new\?([^"')\s]*)/g)].map((m) => m[1]!));
  assert.ok(links.length >= 2);
  for (const link of links) {
    const [name, value] = link.split('=');
    assert.equal(name, 'template', `${link}: a report is pasted by hand, and never goes in an address`);
    assert.ok(existsSync(new URL(value!, folder)), link);
  }
});
