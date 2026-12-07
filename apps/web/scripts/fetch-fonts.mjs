#!/usr/bin/env node
// Downloads Switzer into apps/web/app/fonts before `next dev` / `next build`.
// The ITF Free Font License allows self-hosting but forbids redistributing the
// font file through a public repository, so the .woff2 is gitignored and fetched
// here instead of being committed. Runs from apps/web (the cwd of its scripts).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const TARGET = 'app/fonts/Switzer-Variable.woff2';
// `@1` = the variable upright face (weights 100–900), no italic.
const CSS_URL = 'https://api.fontshare.com/v2/css?f[]=switzer@1&display=swap';

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[fonts] ${url} answered ${res.status}`);
  return res;
}

if (!existsSync(TARGET)) {
  const css = await (await get(CSS_URL)).text();
  const path = css.match(
    /url\('(\/\/cdn\.fontshare\.com\/[^']+\.woff2)'\)/,
  )?.[1];
  if (!path) throw new Error(`[fonts] no Switzer .woff2 URL in ${CSS_URL}`);

  const bytes = Buffer.from(await (await get(`https:${path}`)).arrayBuffer());
  // Refuse an HTML error page saved under a font name: next/font would fail later with a vaguer error.
  if (bytes.subarray(0, 4).toString('latin1') !== 'wOF2') {
    throw new Error('[fonts] the downloaded Switzer file is not a .woff2');
  }

  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, bytes);
  console.log(
    `[fonts] Switzer saved to apps/web/${TARGET} (${bytes.length} bytes)`,
  );
}
