import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { INSERT, EDIT, UPDATE_NOTIFICATIONS } from '../api/orders';
import { swap } from '../scripts/apply-catalog-copy.mjs';

const available = spawnSync('redis-server', ['--version']).status === 0 && spawnSync('redis-cli', ['--version']).status === 0;
test('order scripts execute atomically against Redis, including retries and deleting the last order', { skip: !available && 'redis-server and redis-cli are required' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eliah-redis-test-'));
  const socket = join(dir, 'redis.sock');
  const cli = (...args: string[]) => execFileSync('redis-cli', ['-s', socket, '--raw', ...args], { encoding: 'utf8' }).trim();
  try {
    execFileSync('redis-server', ['--port', '0', '--unixsocket', socket, '--daemonize', 'yes', '--pidfile', join(dir, 'redis.pid'), '--dir', dir, '--save', '', '--appendonly', 'no']);
    const record = JSON.stringify({ id: 'a', status: 'New' });
    const metadata = JSON.stringify({ digest: 'digest', id: 'a' });
    assert.equal(cli('EVAL', INSERT, '2', 'orders', 'retry:1', record, 'digest', metadata), '1');
    assert.equal(cli('EVAL', INSERT, '2', 'orders', 'retry:1', record, 'digest', metadata), '0');
    assert.equal(cli('EVAL', INSERT, '2', 'orders', 'retry:1', record, 'different', metadata), '-1');
    assert.equal(JSON.parse(cli('GET', 'orders')).length, 1);
    assert.equal(cli('EVAL', UPDATE_NOTIFICATIONS, '1', 'orders', 'a', '{"email":"accepted"}'), '1');
    assert.equal(JSON.parse(cli('GET', 'orders'))[0].notifications.email, 'accepted');
    assert.equal(cli('EVAL', EDIT, '1', 'orders', 'missing', 'Paid'), '0');
    assert.equal(cli('EVAL', EDIT, '1', 'orders', 'a', 'Paid'), '1');
    assert.equal(JSON.parse(cli('GET', 'orders'))[0].status, 'Paid');
    assert.equal(cli('EVAL', EDIT, '1', 'orders', 'a', 'delete'), '1');
    assert.equal(cli('GET', 'orders'), '[]');
    const run = promisify(execFile);
    const attempts = await Promise.all(Array.from({ length: 8 }, () => run('redis-cli', ['-s', socket, '--raw', 'EVAL', INSERT, '2', 'orders', 'retry:parallel', record, 'digest', metadata])));
    assert.equal(attempts.filter(result => result.stdout.trim() === '1').length, 1);
    assert.equal(attempts.filter(result => result.stdout.trim() === '0').length, 7);
    assert.equal(JSON.parse(cli('GET', 'orders')).length, 1);
    cli('SET', 'products', '[{"id":"1","description":"old"}]');
    cli('SET', 'iphones', '[]');
    assert.equal(cli('EVAL', swap, '3', 'products', 'iphones', 'copy-marker', 'wrong', '[]', '[]', '[]'), '0');
    assert.equal(JSON.parse(cli('GET', 'products'))[0].description, 'old');
    assert.equal(cli('EVAL', swap, '3', 'products', 'iphones', 'copy-marker', '[{"id":"1","description":"old"}]', '[]', '[{"id":"1","description":"new"}]', '[]'), '1');
    assert.equal(JSON.parse(cli('GET', 'products'))[0].description, 'new');
    assert.equal(cli('EVAL', swap, '3', 'products', 'iphones', 'copy-marker', 'wrong', '[]', '[]', '[]'), '2');
  } finally {
    try { cli('SHUTDOWN', 'NOSAVE'); } catch { /* already stopped */ }
    rmSync(dir, { recursive: true, force: true });
  }
});
