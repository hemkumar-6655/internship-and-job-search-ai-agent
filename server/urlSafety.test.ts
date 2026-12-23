import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeExternalUrl, isBlockedIp } from './urlSafety';

test('isBlockedIp blocks loopback, private, link-local, and metadata addresses', () => {
  assert.equal(isBlockedIp('127.0.0.1'), true);
  assert.equal(isBlockedIp('10.0.0.5'), true);
  assert.equal(isBlockedIp('172.16.0.1'), true);
  assert.equal(isBlockedIp('192.168.1.10'), true);
  assert.equal(isBlockedIp('169.254.169.254'), true);
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIp('8.8.8.8'), false);
  assert.equal(isBlockedIp('93.184.216.34'), false);
});

test('assertSafeExternalUrl rejects dangerous schemes and internal hosts', async () => {
  await assert.rejects(() => assertSafeExternalUrl('file:///etc/passwd'));
  await assert.rejects(() => assertSafeExternalUrl('http://localhost:3000/api/health'));
  await assert.rejects(() => assertSafeExternalUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(() => assertSafeExternalUrl('https://user:pass@example.com/jobs'));
});
