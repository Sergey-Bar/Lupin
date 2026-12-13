import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The translated homes the site published until it went English only. Each was a single
 * `index.md`, so a link to one of them now lands on a small page that sends the reader to the
 * English home instead of a 404.
 */
export const RETIRED_LOCALES = [
  'ar',
  'bn',
  'br',
  'bs',
  'da',
  'de',
  'es',
  'fr',
  'gr',
  'he',
  'it',
  'ja',
  'ko',
  'no',
  'pl',
  'ru',
  'th',
  'tr',
  'uk',
  'vi',
  'zh',
  'zht',
] as const;

export function redirectPage(target: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Lupin</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${target}">
<meta http-equiv="refresh" content="0; url=${target}">
</head>
<body><h1>Lupin is in English now</h1><p><a href="${target}">Go to the Lupin home</a></p></body>
</html>
`;
}

export function writeRetiredLocaleRedirects(outDir: string, base: string): void {
  for (const locale of RETIRED_LOCALES) {
    const dir = join(outDir, locale);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), redirectPage(base));
  }
}
