import os, time, json
from decimal import Decimal
import psycopg
import redis as redis_lib
from psycopg_pool import ConnectionPool
from redis.sentinel import Sentinel
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

CRDB_HOSTS = os.environ.get('CRDB_HOSTS', 'localhost:26257')
SENTINELS = [(h.split(':')[0], int(h.split(':')[1])) for h in
             os.environ.get('SENTINELS', 'localhost:26379').split(',') if h.strip()]
DSN = 'postgresql://root@' + CRDB_HOSTS + '/bank?sslmode=disable'
REDIS_URL = os.environ.get('REDIS_URL', '').strip()

pool = ConnectionPool(DSN, min_size=2, max_size=10, open=True)
sent = Sentinel(SENTINELS, socket_timeout=0.5) if SENTINELS else None


def _cache_redis():
    if REDIS_URL:
        return redis_lib.from_url(
            REDIS_URL, decode_responses=True, socket_connect_timeout=1, socket_timeout=1)
    if not sent:
        raise RuntimeError('no SENTINELS or REDIS_URL')
    return sent.master_for('mymaster', socket_timeout=1, decode_responses=True)


try:
    rw = _cache_redis()
except Exception:
    rw = None

app = FastAPI()


def ms(t0):
    return round((time.perf_counter() - t0) * 1000, 2)


def _accounts_list_key(term: str, limit: int, offset: int) -> str:
    return 'accounts:list:%s:%s:%s' % (term, limit, offset)


def _invalidate_accounts_list_cache():
    if rw is None:
        return
    try:
        for key in rw.scan_iter('accounts:list:*', count=200):
            rw.delete(key)
    except Exception:
        pass


@app.get('/api/account/{acc_id}')
def get_account(acc_id: str, cache: bool = True):
    t0 = time.perf_counter()
    key = 'acc:' + acc_id
    cache_status = 'off' if not cache else 'miss'
    if cache:
        if rw is None:
            cache_status = 'redis_unavailable'
        else:
            try:
                hit = rw.get(key)
                if hit:
                    try:
                        rw.zincrby('hot_accounts', 1, acc_id)
                    except Exception:
                        pass
                    return {
                        'data': json.loads(hit),
                        'source': 'redis',
                        'cache_status': 'hit',
                        'ms': ms(t0),
                    }
            except Exception:
                cache_status = 'redis_error'
    with pool.connection() as conn:
        row = conn.execute(
            'SELECT id::STRING, balance::STRING, branch_id, crdb_internal.node_id() FROM accounts WHERE id = %s',
            (acc_id,)).fetchone()
    if not row:
        raise HTTPException(404, 'not found')
    data = {'id': row[0], 'balance': row[1], 'branch_id': row[2]}
    if cache and rw is not None:
        try:
            rw.set(key, json.dumps(data), ex=60)
            if cache_status == 'miss':
                cache_status = 'stored'
        except Exception:
            cache_status = 'redis_error'
    return {
        'data': data,
        'source': 'cockroachdb',
        'gateway_node': row[3],
        'cache_status': cache_status,
        'ms': ms(t0),
    }


@app.post('/api/transfer')
def transfer(src: str, dst: str, amount: Decimal):
    t0 = time.perf_counter()
    retries = 0
    for attempt in range(5):
        try:
            with pool.connection() as conn:
                with conn.transaction():
                    conn.execute('UPDATE accounts SET balance = balance - %s WHERE id = %s', (amount, src))
                    conn.execute('UPDATE accounts SET balance = balance + %s WHERE id = %s', (amount, dst))
                    conn.execute('INSERT INTO transactions (from_account, to_account, amount) VALUES (%s, %s, %s)',
                                 (src, dst, amount))
            break
        except psycopg.errors.SerializationFailure:
            retries += 1
            time.sleep(0.05 * (attempt + 1))
        except psycopg.errors.CheckViolation:
            raise HTTPException(400, 'so du khong du')
    else:
        raise HTTPException(503, 'qua nhieu lan thu lai')
    if rw is not None:
        try:
            rw.delete('acc:' + src, 'acc:' + dst)
            _invalidate_accounts_list_cache()
            rw.incr('stats:transfers')
        except Exception:
            pass
    return {'ok': True, 'retries': retries, 'ms': ms(t0)}


@app.get('/api/stats/branch')
def stats_branch(branch_id: int | None = None):
    t0 = time.perf_counter()
    sql = 'SELECT branch_id, count(*), sum(balance)::STRING FROM accounts '
    args = ()
    if branch_id:
        sql += 'WHERE branch_id = %s '
        args = (branch_id,)
    sql += 'GROUP BY branch_id ORDER BY branch_id'
    with pool.connection() as conn:
        rows = conn.execute(sql, args).fetchall()
    return {'rows': rows, 'ms': ms(t0)}


@app.get('/api/explain')
def explain(q: str):
    if not q.strip().lower().startswith('select'):
        raise HTTPException(400, 'chi cho phep SELECT')
    with pool.connection() as conn:
        conn.execute('SET statement_timeout = 10000')
        rows = conn.execute('EXPLAIN ANALYZE ' + q).fetchall()
    return {'plan': [r[0] for r in rows]}


@app.get('/api/accounts')
def list_accounts(q: str = '', limit: int = 50, offset: int = 0, cache: bool = True):
    t0 = time.perf_counter()
    limit = min(max(1, limit), 200)
    offset = max(0, offset)
    term = q.strip()
    cache_status = 'off' if not cache else 'miss'
    list_key = _accounts_list_key(term, limit, offset)

    if cache:
        if rw is None:
            cache_status = 'redis_unavailable'
        else:
            try:
                hit = rw.get(list_key)
                if hit:
                    data = json.loads(hit)
                    data['source'] = 'redis'
                    data['cache_status'] = 'hit'
                    data['ms'] = ms(t0)
                    return data
            except Exception:
                cache_status = 'redis_error'

    where = ''
    args: list = []
    if term:
        like = '%' + term + '%'
        where = ' WHERE a.id::STRING ILIKE %s OR c.full_name ILIKE %s'
        args = [like, like]
    from_sql = (
        'FROM accounts a JOIN customers c ON c.id = a.customer_id' + where
    )
    with pool.connection() as conn:
        total = conn.execute('SELECT count(*) ' + from_sql, tuple(args)).fetchone()[0]
        rows = conn.execute(
            'SELECT a.id::STRING, c.full_name, a.balance::STRING, a.branch_id '
            + from_sql + ' ORDER BY a.balance DESC LIMIT %s OFFSET %s',
            tuple(args) + (limit, offset),
        ).fetchall()
    payload = {
        'total': total,
        'limit': limit,
        'offset': offset,
        'q': term,
        'rows': [
            {'id': r[0], 'full_name': r[1], 'balance': r[2], 'branch_id': r[3]}
            for r in rows
        ],
        'source': 'cockroachdb',
        'cache_status': cache_status,
        'ms': ms(t0),
    }
    if cache and rw is not None:
        try:
            store = {k: v for k, v in payload.items() if k not in ('source', 'cache_status', 'ms')}
            rw.set(list_key, json.dumps(store), ex=45)
            if cache_status == 'miss':
                payload['cache_status'] = 'stored'
        except Exception:
            payload['cache_status'] = 'redis_error'
    return payload


@app.get('/api/sample_ids')
def sample_ids(n: int = 5000):
    with pool.connection() as conn:
        rows = conn.execute('SELECT id::STRING FROM accounts LIMIT %s', (n,)).fetchall()
    return {'ids': [r[0] for r in rows]}


@app.get('/api/cluster')
def cluster():
    with pool.connection() as conn:
        nodes = conn.execute(
            'SELECT node_id, address, is_live, ranges, leases FROM crdb_internal.gossip_nodes ORDER BY node_id'
        ).fetchall()
    redis_info = {'master': None, 'replicas': []}
    if sent:
        try:
            redis_info = {
                'master': sent.discover_master('mymaster'),
                'replicas': sent.discover_slaves('mymaster'),
            }
        except Exception:
            pass
    elif REDIS_URL:
        redis_info['master'] = REDIS_URL
    return {'cockroach': nodes, 'redis': redis_info}


@app.get('/api/events')
def events():
    if rw is None:
        return []
    try:
        return rw.xrevrange('events', count=50)
    except Exception:
        return []


app.mount('/', StaticFiles(directory='static', html=True), name='static')
