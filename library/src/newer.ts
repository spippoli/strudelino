// SPDX-License-Identifier: AGPL-3.0-or-later
// Patterns load an exact version of the Library, so a shared one never receives fixes: when it loads, the Library looks
// for a newer version and says so in one line of Strudel's log. It never changes version by itself. See ADR 0007.

/** Every version published, from jsDelivr, which serves the Library. Its labels are not used: see `newer`. */
const VERSIONS = 'https://data.jsdelivr.com/v1/packages/npm/strudelino';

/** The address users load, for the import line to copy. */
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@';

/** 1.0.0 is stable, 1.0.0-beta.1 a beta, 0.0.1-trial.1 a trial. Anything else is not one of our versions. */
const FORM = /^(\d+)\.(\d+)\.(\d+)(?:-(beta|trial)\.(\d+))?$/;

interface Version {
  kind: 'stable' | 'beta' | 'trial';
  /** major, minor, patch, then the stable version above every pre-release of the same number */
  order: number[];
}

function parse(version: string): Version | undefined {
  const m = FORM.exec(version);
  if (!m) return undefined;
  const kind = (m[4] ?? 'stable') as Version['kind'];
  return { kind, order: [Number(m[1]), Number(m[2]), Number(m[3]), kind === 'stable' ? Infinity : Number(m[5])] };
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) return a.order[i]! - b.order[i]!;
  return 0;
}

/**
 * The version of `published` to offer to a page running `current`: the newest one above it, or undefined.
 * A stable version is offered stable versions only. A beta or a trial is offered stable versions and betas. Trials, and
 * names that are not versions such as npm's placeholder 0.0.0-stage, are never offered. npm's labels are not used:
 * until 1.0.0 its `latest` is a trial or a beta.
 */
export function newer(current: string, published: readonly string[]): string | undefined {
  const running = parse(current);
  if (!running) return undefined;
  let best: { name: string; version: Version } | undefined;
  for (const name of published) {
    const version = typeof name === 'string' ? parse(name) : undefined;
    if (!version || version.kind === 'trial') continue;
    if (running.kind === 'stable' && version.kind !== 'stable') continue;
    if (compare(version, running) <= 0 || (best && compare(version, best.version) <= 0)) continue;
    best = { name, version };
  }
  return best?.name;
}

/**
 * Asks `published` for the versions on npm, and logs one line if there is a newer one. Returns at once: the promise
 * it gives settles when the check is over, and never rejects. Says nothing if the check fails.
 */
export async function lookForNewer(
  current: string,
  published: () => Promise<readonly string[]>,
  log: (message: string) => void,
): Promise<void> {
  try {
    const versions = await published();
    if (!Array.isArray(versions)) return;
    const version = newer(current, versions);
    // single quotes: Strudel reads double quotes and backticks as mini-notation
    if (version) log(`[lino] Strudelino ${version} is out. To use it, change the import line to: await import('${ADDRESS}${version}')`);
  } catch {
    // a check that fails is not the user's problem
  }
}

/** The versions jsDelivr lists for the package. `get` stands in for `fetch` in tests. */
export async function fromJsDelivr(get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<string[]> {
  const response = await get(VERSIONS);
  if (!response.ok) throw new Error(`${VERSIONS} answers ${response.status}`);
  const { versions } = (await response.json()) as { versions?: unknown };
  if (!Array.isArray(versions)) throw new Error(`${VERSIONS} lists no versions`);
  return versions.map((entry) => (entry as { version?: unknown } | null)?.version).filter((v) => typeof v === 'string');
}
