import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} relative */
const read = (relative) => readFileSync(path.join(repo, relative), 'utf8');

const html = read('apps/web/index.html');
const nginx = read('infra/nginx/web.conf');

function inlineScript() {
  const lower = html.toLowerCase();
  const open = lower.indexOf('<script>');
  assert.ok(open >= 0, 'index.html has no inline theme script');
  assert.equal(lower.indexOf('<script>', open + 1), -1, 'index.html has a second inline script');
  const close = lower.indexOf('</script>', open);
  assert.ok(close > open, 'the inline theme script is never closed');
  return html.slice(open + '<script>'.length, close);
}

/** @param {string} name */
function cspDirective(name) {
  const header = /add_header\s+Content-Security-Policy\s+"([^"]+)"/u.exec(nginx);
  assert.ok(header, 'infra/nginx/web.conf has no Content-Security-Policy');
  const directive = new RegExp(`(?:^|;\\s*)${name}\\s+([^;]+)`, 'u').exec(header[1]);
  assert.ok(directive, `the web CSP has no ${name} directive`);
  return directive[1].trim();
}

test('the web server CSP hashes the inline theme script rather than allowing unsafe-inline scripts', () => {
  const digest = crypto.createHash('sha256').update(inlineScript(), 'utf8').digest('base64');
  const scriptSrc = cspDirective('script-src');
  assert.ok(
    scriptSrc.includes(`'sha256-${digest}'`),
    `web.conf script-src must carry 'sha256-${digest}' for the inline theme script`,
  );
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false);
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false);
});

test('the web CSP closes everything else the page does not need', () => {
  assert.equal(cspDirective('default-src'), "'self'");
  assert.equal(cspDirective('object-src'), "'none'");
  assert.equal(cspDirective('base-uri'), "'self'");
  assert.equal(cspDirective('frame-ancestors'), "'none'");
  assert.match(
    nginx,
    /add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;/u,
  );
});
