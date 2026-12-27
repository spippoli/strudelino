// SPDX-License-Identifier: AGPL-3.0-or-later
// The built site at an address of this computer, where the browser allows Web MIDI as on a published one: node serve.ts [PORT]
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** Serves a folder as GitHub Pages would, on this computer only. Port 0: any free one. */
export async function serve(folder: string, port = 0) {
  const server = createServer((request, response) => {
    let path = normalize(decodeURIComponent(new URL(request.url!, 'http://x').pathname));
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = readFileSync(join(folder, path));
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => server.close() };
}

if (import.meta.main) {
  const { address } = await serve(join(import.meta.dirname, 'dist'), Number(process.argv[2] ?? 8000));
  console.log(`${address}install/ and ${address}self-test/`);
}
