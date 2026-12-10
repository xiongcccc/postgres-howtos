"""Check isolated template clones, recovery isolation and paused standby WAL receipt."""
import argparse
import json
import os
from pathlib import Path
import select
import subprocess
import tempfile
import time


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pg-bin', type=Path, required=True)
args = parser.parse_args()
bin_dir = args.pg_bin.resolve()
env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
env.update(LC_ALL='C', PGOPTIONS='-c statement_timeout=15000')


def run(name, *params, sql=None):
    return subprocess.run([str(bin_dir / name), *params], input=sql, env=env,
                          text=True, capture_output=True, check=True, timeout=90).stdout.strip()


def line(process):
    ready, _, _ = select.select([process.stdout], [], [], 10)
    assert ready, 'Timed out waiting for psql'
    value = process.stdout.readline().strip()
    assert value, (process.poll(), 'Missing psql output')
    return value


with tempfile.TemporaryDirectory(prefix='howto-119-', dir='/tmp') as temp:
    root = Path(temp)
    primary, branch, standby = [root / name for name in ['primary', 'branch', 'standby']]
    clients = []
    running = []
    try:
        version = run('postgres', '--version')
        assert 'PostgreSQL) 18.' in version, version
        run('initdb', '-D', str(primary), '-A', 'trust', '--no-locale', '-E', 'UTF8')

        def start(data, port, extra=''):
            run('pg_ctl', '-D', str(data), '-l', str(root / (data.name + '.log')),
                '-o', f"-p {port} -k {temp} -c listen_addresses='' -c shared_buffers=32MB "
                '-c archive_mode=off -c max_logical_replication_workers=0 '
                "-c shared_preload_libraries='' " + extra, '-w', 'start')
            running.append(data)

        def params(port, database):
            return ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', temp, '-p', str(port), '-d', database]

        def sql(query, database='postgres', port=55439):
            return run('psql', *params(port, database), sql=query)

        def client(database, query):
            process = subprocess.Popen([str(bin_dir / 'psql'), *params(55439, database)],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                text=True, bufsize=1, env=env)
            clients.append(process)
            process.stdin.write(query + '\n')
            process.stdin.flush()
            return process

        def close(process):
            process.stdin.write('\\q\n')
            process.stdin.flush()
            _, err = process.communicate(timeout=10)
            assert process.returncode == 0, err

        start(primary, 55439)
        assert sql("SHOW file_copy_method;") == 'copy'
        sql("ALTER SYSTEM SET file_copy_method='clone';")
        sql('SELECT pg_reload_conf();')
        for _ in range(100):
            if sql('SHOW file_copy_method;') == 'clone':
                break
            time.sleep(.02)
        assert sql('SHOW file_copy_method;') == 'clone'
        sql('CREATE DATABASE app_template;')
        sql('CREATE TABLE items(id int PRIMARY KEY, v text); '
            "INSERT INTO items SELECT i,md5(i::text) FROM generate_series(1,1000)i;", 'app_template')
        sql('VACUUM FREEZE ANALYZE;', 'app_template')
        holder = client('app_template', "SELECT 'ready';")
        assert line(holder) == 'ready'
        sql('ALTER DATABASE app_template IS_TEMPLATE true;')
        sql('ALTER DATABASE app_template ALLOW_CONNECTIONS false;')
        # Disabling new logins does not disconnect this idle source session.
        holder.stdin.write("SELECT count(*) FROM items;\n")
        holder.stdin.flush()
        assert line(holder) == '1000'
        denied = subprocess.run([str(bin_dir / 'psql'), *params(55439, 'app_template')],
            input='SELECT 1;', env=env, text=True, capture_output=True, timeout=10)
        assert denied.returncode != 0 and 'not currently accepting connections' in denied.stderr
        for strategy in ['FILE_COPY', 'WAL_LOG']:
            result = subprocess.run([str(bin_dir / 'psql'), *params(55439, 'postgres'),
                                     '-v', 'VERBOSITY=sqlstate'],
                input=f'CREATE DATABASE blocked TEMPLATE app_template STRATEGY={strategy};',
                env=env, text=True, capture_output=True, timeout=15)
            assert result.returncode != 0 and '55006' in result.stderr, result.stderr
        close(holder)
        sql('CREATE DATABASE test_a TEMPLATE app_template STRATEGY=FILE_COPY;')
        sql('CREATE DATABASE test_b TEMPLATE app_template STRATEGY=FILE_COPY;')
        assert sql('SELECT count(*) FROM items;', 'test_a') == '1000'
        sql('DELETE FROM items WHERE id<=500;', 'test_a')
        assert sql('SELECT count(*) FROM items;', 'test_a') == '500'
        assert sql('SELECT count(*) FROM items;', 'test_b') == '1000'
        sql('ALTER DATABASE app_template ALLOW_CONNECTIONS true;')
        assert sql('SELECT count(*) FROM items;', 'app_template') == '1000'
        sql('ALTER DATABASE app_template ALLOW_CONNECTIONS false;')
        active = client('test_a', "SELECT 'ready';")
        assert line(active) == 'ready'
        sql('DROP DATABASE test_a WITH (FORCE);')
        active.communicate(timeout=10)
        assert sql("SELECT count(*) FROM pg_database WHERE datname='test_a';") == '0'

        # A supported online base backup, not an unsafe live directory copy.
        sql('CREATE TABLE visible(id int PRIMARY KEY); INSERT INTO visible VALUES(1); '
            'CREATE UNLOGGED TABLE scratch(id int); INSERT INTO scratch VALUES(1),(2),(3);')
        writer = client('postgres', "BEGIN; INSERT INTO visible VALUES(2); SELECT 'uncommitted';")
        assert line(writer) == 'uncommitted'
        run('pg_basebackup', '-h', temp, '-p', '55439', '-D', str(branch),
            '-X', 'stream', '--checkpoint=fast', '--no-sync')
        run('pg_verifybackup', str(branch))
        start(branch, 55440)
        assert sql('SELECT count(*) FROM visible;', port=55440) == '1'
        writer.stdin.write("COMMIT; SELECT 'committed';\n")
        writer.stdin.flush()
        assert line(writer) == 'committed'
        assert sql('SELECT count(*) FROM visible;') == '2'
        assert sql('SELECT count(*) FROM visible;', port=55440) == '1'
        sql('INSERT INTO visible VALUES(3);', port=55440)
        assert sql('SELECT array_agg(id ORDER BY id) FROM visible;') == '{1,2}'
        assert sql('SELECT array_agg(id ORDER BY id) FROM visible;', port=55440) == '{1,3}'
        assert sql('SELECT count(*) FROM scratch;') == '3'
        assert sql('SELECT count(*) FROM scratch;', port=55440) == '0'
        assert 'redo starts' in (root / 'branch.log').read_text()
        close(writer)

        # WAL reception remains live after replay is confirmed paused.
        run('pg_basebackup', '-h', temp, '-p', '55439', '-D', str(standby),
            '-X', 'stream', '--checkpoint=fast', '--no-sync', '-R')
        start(standby, 55441)
        assert sql('SELECT pg_is_in_recovery();', port=55441) == 't'
        for _ in range(200):
            if sql('SELECT count(*) FROM visible;', port=55441) == '2':
                break
            time.sleep(.05)
        sql('SELECT pg_wal_replay_pause();', port=55441)
        for _ in range(200):
            if sql('SELECT pg_get_wal_replay_pause_state();', port=55441) == 'paused':
                break
            time.sleep(.02)
        assert sql('SELECT pg_get_wal_replay_pause_state();', port=55441) == 'paused'
        replay = sql('SELECT pg_last_wal_replay_lsn();', port=55441)
        sql('INSERT INTO visible VALUES(4);')
        target = sql('SELECT pg_current_wal_flush_lsn();')
        for _ in range(200):
            received = sql(f"SELECT coalesce(pg_last_wal_receive_lsn()>='{target}'::pg_lsn,false);", port=55441)
            if received == 't':
                break
            time.sleep(.05)
        assert received == 't'
        assert sql('SELECT pg_last_wal_replay_lsn();', port=55441) == replay
        assert sql('SELECT count(*) FROM visible;', port=55441) == '2'
        sql('SELECT pg_wal_replay_resume();', port=55441)
        for _ in range(200):
            if sql('SELECT count(*) FROM visible;', port=55441) == '3':
                break
            time.sleep(.02)
        assert sql('SELECT count(*) FROM visible;', port=55441) == '3'
        print(json.dumps({'postgres': version, 'file_copy_method': 'clone',
            'idle_source_blocks_both_strategies': True, 'allow_connections_does_not_kill_existing': True,
            'template_test_a_test_b_source_rows': [500, 1000, 1000], 'drop_force': 'pass',
            'verified_online_backup_restores': True, 'primary_vs_branch_ids': [[1, 2], [1, 3]],
            'unlogged_primary_vs_branch_rows': [3, 0],
            'paused_standby_receives_without_replaying': True, 'resume_catches_up': True,
            'scope': 'PG18.4 local clone/recovery mechanics only; no ZFS, cloud product or benchmark reproduction'},
            ensure_ascii=False, indent=2))
    finally:
        for process in clients:
            if process.poll() is None:
                process.terminate()
            process.communicate(timeout=10)
        for data in reversed(running):
            if (data / 'postmaster.pid').exists():
                run('pg_ctl', '-D', str(data), '-m', 'fast', '-w', 'stop')
