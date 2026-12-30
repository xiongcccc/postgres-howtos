// Usage: node maintenance/122-verify.cjs /path/to/postgresql/bin
// POSIX only. The temporary cluster accepts local sockets inside a private directory.
const assert = require('node:assert/strict');
const {execFileSync, spawn} = require('node:child_process');
const {mkdtempSync, rmSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

const bin = process.argv[2] || '';
const root = mkdtempSync('/tmp/pgcw-');
const data = join(root, 'data');
const env = {PATH: process.env.PATH, LC_ALL: 'C', PGHOST: root, PGPORT: '55390', PGDATABASE: 'postgres', PGUSER: 'cwtest'};
function run(name, args) {
  return execFileSync(join(bin, name), args, {env, encoding: 'utf8', timeout: 30000}).trim();
}
const sql = query => run('psql', ['-XAtq', '-c', query]);
const cases = {
  statement_timeout: 'canceling statement due to statement timeout',
  cancel: 'canceling statement due to user request',
  terminate: 'server closed the connection unexpectedly',
  transaction_timeout: 'terminating connection due to transaction timeout'
};

async function check(mode) {
  const name = 'test_' + mode;
  const timed = mode.endsWith('timeout');
  const setting = timed ? mode + '=1500ms' : 'statement_timeout=0';
  const client = spawn(join(bin, 'psql'), ['-XAtq', '-c',
    "SELECT repeat('a',1024),generate_series(1,32768) FROM pg_sleep(0.65)"], {
    env: {...env, PGAPPNAME: name, PGOPTIONS: '-c ' + setting},
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let error = '';
  client.stderr.on('data', chunk => { error += chunk; });
  const closed = new Promise(resolve => client.once('close', resolve));
  const watchdog = setTimeout(() => client.kill('SIGKILL'), 15000);
  try {
    let pid;
    for (let n = 0; n < 25 && !pid; n++) {
      await delay(15);
      pid = sql("SELECT pid FROM pg_stat_activity WHERE application_name='" + name + "' AND state='active'");
    }
    assert.match(pid, /^[0-9]+$/);
    client.kill('SIGSTOP');
    const state = () => sql("SELECT state,wait_event_type,wait_event,round(extract(epoch FROM now()-query_start),2) FROM pg_stat_activity WHERE pid=" + pid);
    await delay(timed ? 2550 : 1100);
    const before = state();
    assert.match(before, /^active\|Client\|ClientWrite\|/);
    if (timed) assert.ok(Number(before.split('|')[3]) > 1.5);
    if (mode === 'cancel') assert.equal(sql('SELECT pg_cancel_backend(' + pid + ')'), 't');
    if (mode === 'terminate') assert.equal(sql('SELECT pg_terminate_backend(' + pid + ',3000)'), 't');
    await delay(450);
    const after = state();
    if (mode === 'terminate') assert.equal(after, '');
    else assert.match(after, /^active\|Client\|ClientWrite\|/);
    client.kill('SIGCONT');
    assert.notEqual(await closed, 0);
    assert.ok(error.includes(cases[mode]), error);
    console.log(mode, before, '=>', after || 'gone', error.split('\n')[0]);
  } finally {
    clearTimeout(watchdog);
    if (client.exitCode === null && client.signalCode === null) client.kill('SIGKILL');
    await closed;
  }
}

async function main() {
  let running = false;
  try {
    run('initdb', ['-U', env.PGUSER, '-A', 'trust', '--no-locale', '-E', 'UTF8', '-D', data]);
    const options = "-c listen_addresses='' -k " + root + " -p " + env.PGPORT + " -c max_connections=12 -c shared_buffers=24MB";
    run('pg_ctl', ['-D', data, '-o', options, '-l', join(root, 'pg.log'), '-w', 'start']);
    running = true;
    const version = sql('SHOW server_version');
    console.log(version);
    for (const mode of Object.keys(cases)) {
      if (mode === 'transaction_timeout' && parseInt(version, 10) < 17) continue;
      await check(mode);
    }
  } finally {
    if (running) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(root, {recursive: true, force: true});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
