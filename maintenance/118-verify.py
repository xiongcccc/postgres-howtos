"""Check JSON semantics, TOAST storage and GIN mechanics; not benchmark timings."""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import random
import subprocess
import tempfile


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pg-bin', type=Path, required=True)
args = parser.parse_args()
bin_dir = args.pg_bin.resolve()
env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
env.update(LC_ALL='C', PGOPTIONS='-c statement_timeout=15000')


def run(name, *params, sql=None):
    return subprocess.run([str(bin_dir / name), *params], input=sql, env=env,
                          capture_output=True, text=True, check=True, timeout=60).stdout.strip()


# Same small/medium generators and seed scheme as the author's run.sh,
# checked on 2026-11-12. Counts are reduced; no timing comparison is made.
WORDS = ('account invoice ledger booking flight aircraft pilot member balance tenant '
         'schedule settlement payment refund receipt customer project hangar report export '
         'import status review approved pending draft closed monthly weekly annual total net '
         'gross amount currency reference period journal entry line item product service '
         'support request response timeout retry session token region cluster').split()
COUNTRY = ['NL', 'BE', 'DE', 'FR', 'GB', 'ES', 'IT', 'SE', 'NO', 'DK', 'AT', 'CH']


def base(r):
    return r.choices(['active', 'paused', 'closed'], [60, 25, 15])[0], 'r%03d' % r.randrange(1000)


def sent(r, n):
    return ' '.join(r.choice(WORDS) for _ in range(n))


def hexs(r, n):
    return '%0*x' % (n, r.getrandbits(n * 4))


def date(r):
    return '2026-%02d-%02dT%02d:%02d:%02dZ' % (
        r.randint(1, 12), r.randint(1, 28), r.randrange(24), r.randrange(60), r.randrange(60))


def small(r, i):
    st, tag = base(r)
    return {'first': hexs(r, 8), 'id': i, 'status': st, 'tag': tag,
            'plan': r.choice(['free', 'pro', 'team']), 'country': r.choice(COUNTRY),
            'score': round(r.random() * 100, 2), 'active': r.random() < .8,
            'email': 'user%d@example.com' % i, 'created': date(r), 'last': hexs(r, 8)}


def medium(r, i):
    st, tag = base(r)
    return {'first': hexs(r, 8), 'id': i, 'status': st, 'tag': tag,
        'customer': {'name': sent(r, 2), 'email': 'user%d@example.com' % i,
            'address': {'street': sent(r, 2), 'number': r.randint(1, 300), 'city': r.choice(WORDS),
                        'postcode': '%04d AB' % r.randint(1000, 9999), 'country': r.choice(COUNTRY)}},
        'order': {'currency': 'EUR', 'created': date(r),
            'lines': [{'sku': 's%04d' % r.randrange(5000), 'name': sent(r, 3),
                       'qty': r.randint(1, 9), 'price': round(r.random() * 500, 2),
                       'vat': .21} for _ in range(7)],
            'totals': {'net': round(r.random() * 3000, 2), 'vat': round(r.random() * 600, 2)}},
        'events': [{'type': r.choice(WORDS), 'at': date(r), 'actor': 'user%d' % r.randrange(9999),
                    'note': sent(r, 4)} for _ in range(5)],
        'meta': {'source': r.choice(WORDS), 'version': 3, 'flags': ['a', 'b', 'c']},
        'last': hexs(r, 8)}


with tempfile.TemporaryDirectory(prefix='howto-118-', dir='/tmp') as temp:
    data = Path(temp) / 'data'
    log = Path(temp) / 'postgres.log'
    try:
        version = run('postgres', '--version')
        assert 'PostgreSQL) 18.' in version, version
        run('initdb', '-D', str(data), '-A', 'trust', '--no-locale', '-E', 'UTF8')
        run('pg_ctl', '-D', str(data), '-l', str(log), '-o',
            f"-p 55438 -k {temp} -c listen_addresses='' -c shared_buffers=32MB "
            '-c autovacuum=off -c jit=off -c max_parallel_workers_per_gather=0', '-w', 'start')
        params = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', temp, '-p', '55438', '-d', 'postgres']

        def sql(query):
            return run('psql', *params, sql=query)

        def fails(query, code):
            result = subprocess.run([str(bin_dir / 'psql'), *params, '-v', 'VERBOSITY=sqlstate'],
                                    input=query, env=env, capture_output=True, text=True, timeout=20)
            assert result.returncode != 0 and code in result.stderr, (query, result.stderr)

        assert sql("SELECT '{\"a\":1,\"a\":2}'::json->>'a', "
                   "'{\"a\":1,\"a\":2}'::jsonb, "
                   "'{\"a\":1,\"a\":2}' IS JSON WITH UNIQUE KEYS;") == '2|{"a": 2}|f'
        assert sql("SELECT count(*) FROM json_object_keys('{\"a\":1,\"a\":2}'::json);") == '2'
        assert sql("SELECT '{\"zebra\":1,\"a\":2,\"mm\":3}'::jsonb;") == '{"a": 2, "mm": 3, "zebra": 1}'
        assert sql("SELECT length('{ \"a\" :  1 }'::json::text), "
                   "length('{ \"a\" :  1 }'::jsonb::text);") == '12|8'
        assert sql("SELECT '1.10'::jsonb,'1e2'::jsonb,'1E-2'::jsonb,'-0'::jsonb, "
                   "length('1e400'::jsonb::text),'[1.10]'::jsonb='[1.1]'::jsonb;") == '1.10|100|0.01|0|401|t'
        precise = '123456789012345678901234567890.123456789'
        assert sql(f"SELECT '{precise}'::jsonb;") == precise
        assert sql("SELECT '1e200000'::json;") == '1e200000'
        fails("SELECT '1e200000'::jsonb;", '22003')
        for value in [r'"\u0000"', r'"\ud83d"']:
            assert sql(f"SELECT '{value}'::json;") == value
            fails(f"SELECT '{value}'::jsonb;", '22P05' if '0000' in value else '22P02')
        fails("SELECT '\"\\u0000\"'::json->>0;", '22P05')
        sql("CREATE TABLE g(j json,b jsonb); INSERT INTO g VALUES "
            "('{\"a\":1}','{\"a\":1}'),('{\"a\": 1}','{\"a\": 1}'),('{\"a\":1.0}','{\"a\":1.0}');")
        assert sql('SELECT b,count(*) FROM g GROUP BY b;') == '{"a": 1}|3'
        assert sql('SELECT count(*) FROM (SELECT j FROM g UNION ALL SELECT j FROM g) s;') == '6'
        for query, code in [
            ('SELECT j=j FROM g;', '42883'), ('SELECT j,count(*) FROM g GROUP BY j;', '42883'),
            ('SELECT DISTINCT j FROM g;', '42883'), ('SELECT j FROM g ORDER BY j;', '42883'),
            ('SELECT j FROM g UNION SELECT j FROM g;', '42883'),
            ("SELECT j IN ('{}'::json) FROM g;", '42883'),
            ('SELECT min(j) FROM g;', '42883'), ('SELECT min(b) FROM g;', '42883'),
            ('CREATE TABLE pk_json(j json PRIMARY KEY);', '42704'),
            ('CREATE INDEX ON g USING gin(j);', '42704'),
            ("SELECT '{}'::json @> '{}'::json;", '42883'),
            ("SELECT json_set('{}'::json,'{a}','2');", '42883'),
            ("SELECT jsonb_set('{}'::json,'{a}','2');", '42883')]:
            fails(query, code)
        sql('CREATE TABLE pk_jsonb(b jsonb PRIMARY KEY);')

        storage = []
        for name, generator, count in [('small', small, 1000), ('medium', medium, 200)]:
            rng = random.Random(hashlib.sha256(name.encode()).digest())
            docs = [generator(rng, i) for i in range(1, count + 1)]
            for form in ['compact', 'pretty']:
                texts = [json.dumps(d, separators=(',', ':')) if form == 'compact'
                         else json.dumps(d, indent=2) for d in docs]
                # CSV COPY preserves embedded newlines and quotes exactly.
                stream = io.StringIO()
                writer = csv.writer(stream, lineterminator='\n')
                writer.writerows(enumerate(texts, 1))
                for compression in ['pglz', 'lz4']:
                    for typ in ['json', 'jsonb']:
                        table = f'{name}_{form}_{compression}_{typ}'
                        sql(f'CREATE TABLE {table}(id bigint,doc {typ} COMPRESSION {compression});')
                        sql(f'COPY {table} FROM STDIN CSV;\n{stream.getvalue()}\\.\n')
                        sql(f'VACUUM (ANALYZE) {table};')
                        result = json.loads(sql(f"SELECT json_build_object('rows',count(*), "
                            "'compressed',count(*) FILTER (WHERE pg_column_compression(doc) IS NOT NULL), "
                            "'external',count(*) FILTER (WHERE pg_column_toast_chunk_id(doc) IS NOT NULL), "
                            "'stored_bytes',round(avg(pg_column_size(doc)),1), "
                            "'raw_bytes',round(avg(pg_column_size(doc::text::" + typ + ")),1), "
                            "'read_sum',sum(length(doc->>'first')), "
                            f"'table_bytes',pg_total_relation_size('{table}')) FROM {table};"))
                        assert result['rows'] == count and result['read_sum'] == count * 8
                        if name == 'small' or (name == 'medium' and form == 'compact' and typ == 'json'):
                            assert result['compressed'] == 0, result
                        else:
                            assert result['compressed'] == count, result
                        storage.append(dict(table=table, **result))
            if name == 'small':
                table = 'small_compact_pglz_jsonb'
                # A present rare value ensures index and heap results can be compared.
                pattern = sql(f"SELECT doc->>'tag' FROM {table} LIMIT 1;")
                query = f"SELECT count(*) FROM {table} WHERE doc @> '{{\"tag\":\"{pattern}\"}}'"
                baseline = sql(query)
                assert int(baseline) > 0
                for ops in ['jsonb_ops', 'jsonb_path_ops']:
                    sql(f'CREATE INDEX gix ON {table} USING gin(doc {ops});')
                    plan = sql('SET enable_seqscan=off; EXPLAIN (FORMAT JSON) ' + query)
                    assert 'Bitmap Index Scan' in plan and 'gix' in plan
                    assert sql(query) == baseline
                    sql('DROP INDEX gix;')
                # json can also use an explicitly cast expression index.
                sql('CREATE INDEX expr_gix ON small_compact_pglz_json USING gin((doc::jsonb));')
                expr = "SELECT count(*) FROM small_compact_pglz_json WHERE doc::jsonb @> '{\"tag\":\"" + pattern + "\"}'"
                assert sql(expr) == baseline
                assert 'expr_gix' in sql('SET enable_seqscan=off; EXPLAIN (FORMAT JSON) ' + expr)

        # A deterministic, weakly compressible document is stored out of line.
        sql("CREATE TABLE external_doc(id int PRIMARY KEY,state text,doc jsonb); "
            "INSERT INTO external_doc SELECT 1,'active', "
            "jsonb_build_object('status','active','items',jsonb_agg(md5(i::text))) "
            "FROM generate_series(1,700) i;")
        chunk = sql('SELECT pg_column_toast_chunk_id(doc) FROM external_doc;')
        assert chunk
        sql("UPDATE external_doc SET state='paused';")
        assert sql('SELECT pg_column_toast_chunk_id(doc) FROM external_doc;') == chunk
        sql("UPDATE external_doc SET doc=jsonb_set(doc,'{status}','\"paused\"');")
        assert sql('SELECT pg_column_toast_chunk_id(doc) FROM external_doc;') != chunk

        print(json.dumps({'postgres': version, 'semantics': 'pass', 'gin_and_cast_expression_index': 'pass',
                          'unchanged_external_document_reused_on_column_update': True,
                          'scope': 'Reduced small/medium fixtures, JSON semantics and GIN mechanics only; no author timing reproduction',
                          'storage': storage}, ensure_ascii=False, indent=2))
    finally:
        if (data / 'postmaster.pid').exists():
            run('pg_ctl', '-D', str(data), '-m', 'fast', '-w', 'stop')
