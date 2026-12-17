import { describe, expect, it } from 'vitest';
import { isLinkLocalConnectorHost } from './src/index.js';

/**
 * The link-local guard the Jira and GitHub base URLs share.
 *
 * A private or loopback tenant is a supported deployment; the link-local block and the
 * metadata names are not, because a base URL there sends the connector's bearer token to
 * the cloud metadata service.
 */
describe('isLinkLocalConnectorHost', () => {
  it.each([
    ['169.254.169.254', true],
    ['169.254.0.1', true],
    ['[fe80::1]', true],
    ['fe80::1%eth0', true],
    ['febf:ffff::1', true],
    ['metadata.google.internal', true],
    ['metadata', true],
    // The URL parser normalises `[::ffff:169.254.169.254]` to this form.
    ['[::ffff:a9fe:a9fe]', true],
    ['::ffff:169.254.169.254', true],
    ['::ffff:c0a8:0101', false],
    ['10.0.0.5', false],
    ['127.0.0.1', false],
    ['192.168.1.10', false],
    ['[::1]', false],
    ['2001:db8::1', false],
    ['acme.atlassian.net', false],
    ['metadata.example.com', false],
  ])('%s -> %s', (host, blocked) => {
    expect(isLinkLocalConnectorHost(host)).toBe(blocked);
  });
});
