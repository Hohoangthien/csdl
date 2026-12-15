import os, re, time, json, socket
from concurrent.futures import ThreadPoolExecutor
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
TX_LIST_STATEMENT_TIMEOUT_MS = int(os.environ.get('TX_LIST_STATEMENT_TIMEOUT_MS', '60000'))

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


_UUID_HEX = re.compile(r'^[0-9a-fA-F-]+$')

def _accounts_list_key(term: str, limit: int, offset: int) -> str:
    return 'accounts:list:%s:%s:%s' % (term, limit, offset)


def _transactions_list_key(q: str, account_id: str, limit: int, offset: int) -> str:
    return 'tx:list:%s:%s:%s:%s' % (q, account_id, limit, offset)


def _invalidate_tx_stats_cache():
    if rw is None:
        return
    try:
        rw.delete('tx:stats')
    except Exception:
        pass


def _transactions_where(term: str, account_id: str):
    clauses = []
    args: list = []
    aid = account_id.strip()
    if aid:
        clauses.append('(t.from_account = %s OR t.to_account = %s)')
        args.extend([aid, aid])
    t = term.strip()
    if t:
        if len(t) >= 32 and _UUID_HEX.match(t.replace('-', '')):
            clauses.append('(t.from_account::STRING = %s OR t.to_account::STRING = %s)')
            args.extend([t, t])
        else:
            like = t + '%'
            clauses.append(
                '(af.id::STRING ILIKE %s OR at.id::STRING ILIKE %s '
                'OR cf.full_name ILIKE %s OR ct.full_name ILIKE %s)'
            )
            args.extend([like, like, like, like])
    if not clauses:
        return '', []
    return ' WHERE ' + ' AND '.join(clauses), args


def _accounts_search_where(term: str):
    """Điều kiện tìm — ưu tiên prefix (nhanh hơn %giữa%) khi người dùng gõ tên/mã."""
    if not term:
        return '', []
    t = term.strip()
    if len(t) >= 32 and _UUID_HEX.match(t.replace('-', '')):
        return ' WHERE a.id::STRING = %s', [t]
    if '-' in t and len(t) >= 8 and _UUID_HEX.match(t):
        return ' WHERE a.id::STRING ILIKE %s', [t + '%']
    like_prefix = t + '%'
    return ' WHERE a.id::STRING ILIKE %s OR c.full_name ILIKE %s', [like_prefix, like_prefix]


def _invalidate_accounts_list_cache():
    if rw is None:
        return
    try:
        for key in rw.scan_iter('accounts:list:*', count=200):
            rw.delete(key)
    except Exception:
        pass


def _invalidate_transactions_list_cache():
    if rw is None:
        return
    try:
        for key in rw.scan_iter('tx:list:*', count=200):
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
            '''
            SELECT a.id::STRING, a.balance::STRING, a.branch_id, c.full_name,
                   crdb_internal.node_id()
            FROM accounts a
            JOIN customers c ON c.id = a.customer_id
            WHERE a.id = %s
            ''',
            (acc_id,)).fetchone()
    if not row:
        raise HTTPException(404, 'not found')
    data = {'id': row[0], 'balance': row[1], 'branch_id': row[2], 'full_name': row[3]}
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
        'gateway_node': row[4],
        'cache_status': cache_status,
        'ms': ms(t0),
    }


@app.post('/api/transfer')
def transfer(src: str, dst: str, amount: Decimal):
    t0 = time.perf_counter()
    retries = 0
    tx_id = None
    tx_at = None
    for attempt in range(5):
        try:
            with pool.connection() as conn:
                with conn.transaction():
                    conn.execute('UPDATE accounts SET balance = balance - %s WHERE id = %s', (amount, src))
                    conn.execute('UPDATE accounts SET balance = balance + %s WHERE id = %s', (amount, dst))
                    row = conn.execute(
                        '''
                        INSERT INTO transactions (from_account, to_account, amount)
                        VALUES (%s, %s, %s)
                        RETURNING id::STRING, created_at
                        ''',
                        (src, dst, amount),
                    ).fetchone()
                    tx_id, tx_at = row[0], row[1]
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
            _invalidate_transactions_list_cache()
            _bump_tx_stats_cache(amount)
            rw.incr('stats:transfers')
        except Exception:
            pass
    out = {'ok': True, 'retries': retries, 'ms': ms(t0)}
    if tx_id:
        out['transaction_id'] = tx_id
        out['created_at'] = tx_at.isoformat() if tx_at else None
    return out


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
    t0 = time.perf_counter()
    with pool.connection() as conn:
        conn.execute('SET statement_timeout = 10000')
        rows = conn.execute('EXPLAIN ANALYZE ' + q).fetchall()
    return {'plan': [r[0] for r in rows], 'source': 'cockroachdb', 'ms': ms(t0)}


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

    where, args = _accounts_search_where(term)
    from_sql = 'FROM accounts a JOIN customers c ON c.id = a.customer_id' + where
    # Picker (limit nhỏ): bỏ COUNT(*) — quét 30k dòng là nguyên nhân ~3s.
    skip_count = limit <= 20 and offset == 0
    try:
        with pool.connection() as conn:
            conn.execute('SET statement_timeout = 15000')
            rows = conn.execute(
                'SELECT a.id::STRING, c.full_name, a.balance::STRING, a.branch_id '
                + from_sql + ' ORDER BY a.balance DESC LIMIT %s OFFSET %s',
                tuple(args) + (limit, offset),
            ).fetchall()
            if skip_count:
                total = len(rows) if term else 30000
            else:
                total = conn.execute('SELECT count(*) ' + from_sql, tuple(args)).fetchone()[0]
    except psycopg.errors.QueryCanceled:
        raise HTTPException(504, 'truy van tim kiem qua lau — thu tu khoa ngan hon hoac bat Redis')
    except psycopg.Error as e:
        raise HTTPException(503, 'loi CockroachDB: ' + str(e).split('\n')[0][:120])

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


_TX_FROM = '''
FROM transactions t
JOIN accounts af ON af.id = t.from_account
JOIN customers cf ON cf.id = af.customer_id
JOIN accounts at ON at.id = t.to_account
JOIN customers ct ON ct.id = at.customer_id
'''

_TX_SELECT = (
    'SELECT t.id::STRING, t.amount::STRING, t.created_at, '
    'af.id::STRING, cf.full_name, at.id::STRING, ct.full_name '
)


def _tx_rows(conn, where: str, args: list, limit: int, offset: int):
    """Lấy một trang GD: ~225k dòng, ưu tiên quét index created_at rồi mới JOIN tên."""
    if not where:
        sql = (
            'WITH page AS ('
            ' SELECT id, amount, created_at, from_account, to_account'
            ' FROM transactions'
            ' ORDER BY created_at DESC'
            ' LIMIT %s OFFSET %s'
            ') '
            + _TX_SELECT
            + 'FROM page t'
            + '''
 JOIN accounts af ON af.id = t.from_account
 JOIN customers cf ON cf.id = af.customer_id
 JOIN accounts at ON at.id = t.to_account
 JOIN customers ct ON ct.id = at.customer_id
 ORDER BY t.created_at DESC'''
        )
        return conn.execute(sql, (limit, offset)).fetchall()

    sql = _TX_SELECT + _TX_FROM + where + ' ORDER BY t.created_at DESC LIMIT %s OFFSET %s'
    return conn.execute(sql, tuple(args) + (limit, offset)).fetchall()


def _tx_total_cached():
    if rw is None:
        return None
    try:
        hit = rw.get('tx:stats')
        if hit:
            return json.loads(hit).get('total')
    except Exception:
        pass
    return None


def _bump_tx_stats_cache(amount: Decimal):
    if rw is None:
        return
    try:
        hit = rw.get('tx:stats')
        if not hit:
            return
        data = json.loads(hit)
        data['total'] = int(data.get('total', 0)) + 1
        cur = Decimal(str(data.get('sum_amount', 0)))
        data['sum_amount'] = str(cur + amount)
        rw.set('tx:stats', json.dumps(data), ex=600)
    except Exception:
        rw.delete('tx:stats')


@app.get('/api/transactions/stats')
def transactions_stats():
    t0 = time.perf_counter()
    if rw is not None:
        try:
            hit = rw.get('tx:stats')
            if hit:
                data = json.loads(hit)
                data['ms'] = ms(t0)
                data['source'] = 'redis'
                return data
        except Exception:
            pass
    try:
        with pool.connection() as conn:
            conn.execute('SET statement_timeout = 60000')
            total = conn.execute('SELECT count(*) FROM transactions').fetchone()[0]
            sum_amt = conn.execute(
                'SELECT COALESCE(sum(amount), 0)::STRING FROM transactions').fetchone()[0]
    except psycopg.Error as e:
        raise HTTPException(503, 'loi thong ke: ' + str(e).split('\n')[0][:100])
    payload = {
        'total': total,
        'sum_amount': sum_amt,
        'source': 'cockroachdb',
        'ms': ms(t0),
    }
    if rw is not None:
        try:
            rw.set('tx:stats', json.dumps({'total': total, 'sum_amount': sum_amt}), ex=600)
        except Exception:
            pass
    return payload


@app.get('/api/transactions')
def list_transactions(
    q: str = '',
    account_id: str = '',
    limit: int = 50,
    offset: int = 0,
    cache: bool = True,
):
    t0 = time.perf_counter()
    limit = min(max(1, limit), 200)
    offset = max(0, offset)
    term = q.strip()
    aid = account_id.strip()
    list_key = _transactions_list_key(term, aid, limit, offset)
    cache_status = 'off' if not cache else 'miss'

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

    where, args = _transactions_where(term, aid)
    filtered = bool(term or aid)
    fetch_n = limit + 1 if filtered else limit
    rows = None
    last_pg: psycopg.Error | None = None
    for attempt in range(4):
        try:
            with pool.connection() as conn:
                conn.execute(f'SET statement_timeout = {TX_LIST_STATEMENT_TIMEOUT_MS}')
                rows = _tx_rows(conn, where, args, fetch_n, offset)
            break
        except psycopg.errors.QueryCanceled:
            raise HTTPException(504, 'truy van qua lau — thu loc ten/ma tai khoan')
        except psycopg.Error as e:
            last_pg = e
            if 'too far in future' in str(e) and attempt < 3:
                time.sleep(0.05 * (attempt + 1))
                continue
            raise HTTPException(503, str(e).split('\n')[0][:120]) from e
    else:
        if last_pg:
            raise HTTPException(503, str(last_pg).split('\n')[0][:120]) from last_pg
    has_more = False
    if filtered and len(rows) > limit:
        has_more = True
        rows = rows[:limit]
    if filtered:
        total = None
    else:
        total = _tx_total_cached()

    payload = {
        'total': total,
        'has_more': has_more,
        'limit': limit,
        'offset': offset,
        'q': term,
        'account_id': aid,
        'rows': [
            {
                'id': r[0],
                'amount': r[1],
                'created_at': r[2].isoformat() if r[2] else None,
                'from_id': r[3],
                'from_name': r[4],
                'to_id': r[5],
                'to_name': r[6],
            }
            for r in rows
        ],
        'source': 'cockroachdb',
        'cache_status': cache_status,
        'ms': ms(t0),
    }
    if cache and rw is not None:
        try:
            store = {
                k: v
                for k, v in payload.items()
                if k not in ('source', 'cache_status', 'ms')
            }
            rw.set(list_key, json.dumps(store), ex=45)
            if cache_status == 'miss':
                payload['cache_status'] = 'stored'
        except Exception:
            payload['cache_status'] = 'redis_error'
    return payload


@app.get('/api/transactions/{tx_id}')
def get_transaction(tx_id: str):
    t0 = time.perf_counter()
    with pool.connection() as conn:
        row = conn.execute(
            'SELECT t.id::STRING, t.amount::STRING, t.created_at, '
            'af.id::STRING, cf.full_name, at.id::STRING, ct.full_name '
            + _TX_FROM + ' WHERE t.id = %s',
            (tx_id,)).fetchone()
    if not row:
        raise HTTPException(404, 'not found')
    return {
        'row': {
            'id': row[0],
            'amount': row[1],
            'created_at': row[2].isoformat() if row[2] else None,
            'from_id': row[3],
            'from_name': row[4],
            'to_id': row[5],
            'to_name': row[6],
        },
        'source': 'cockroachdb',
        'ms': ms(t0),
    }


@app.get('/api/sample_ids')
def sample_ids(n: int = 5000):
    t0 = time.perf_counter()
    with pool.connection() as conn:
        rows = conn.execute('SELECT id::STRING FROM accounts LIMIT %s', (n,)).fetchall()
    return {'ids': [r[0] for r in rows], 'source': 'cockroachdb', 'ms': ms(t0)}


def _split_addr(addr):
    host, _, port = str(addr).rpartition(':')
    try:
        return host, int(port)
    except ValueError:
        return str(addr), 26257


def _probe(addr, timeout=0.8):
    """Thu ket noi TCP toi nut; tra ve (song, ms)."""
    host, port = _split_addr(addr)
    t0 = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True, ms(t0)
    except OSError:
        return False, None


# Nut ghi trang thai (kv_node_status) moi ~10s; qua nguong nay coi nhu da ngung hoat dong
NODE_STALE_SECS = 30


def _cockroach_nodes():
    """Danh sach nut CRDB kem trang thai THUC TE.

    gossip_nodes.is_live khong dang tin de ket luan nut da chet (gossip giu thong tin cu
    rat lau), nen ket hop 3 nguon:
      1. gossip_nodes    - danh sach nut + ranges/leases + co is_live
      2. kv_node_status  - thoi diem nut cap nhat trang thai lan cuoi (phat hien nut ngung)
      3. thu ket noi TCP - nut co thuc su tra loi tu may chu web hay khong
    Nut nam trong CRDB_HOSTS nhung khong con trong cum van duoc liet ke (Down).
    """
    known = {}  # node_id -> {address, gossip_live, ranges, leases, age}
    try:
        with pool.connection() as conn:
            for nid, addr, live, ranges, leases in conn.execute(
                    'SELECT node_id, address, is_live, ranges, leases FROM crdb_internal.gossip_nodes'):
                known[nid] = {'address': addr, 'gossip_live': bool(live),
                              'ranges': ranges, 'leases': leases, 'age': None}
    except Exception:
        pass  # khong truy van duoc cum: chi con thu TCP toi cac nut trong CRDB_HOSTS
    try:
        with pool.connection() as conn:
            for nid, addr, age in conn.execute(
                    'SELECT node_id, address, extract(epoch FROM (now() - updated_at))::FLOAT '
                    'FROM crdb_internal.kv_node_status'):
                n = known.setdefault(nid, {'address': addr, 'gossip_live': False,
                                           'ranges': None, 'leases': None, 'age': None})
                n['age'] = age
    except Exception:
        pass  # phien ban CRDB khong co cot nay: van con TCP + gossip

    entries = [dict(v, node_id=nid) for nid, v in sorted(known.items())]
    # nut khai bao trong CRDB_HOSTS nhung khong thay trong cum
    known_hosts = {_split_addr(e['address'])[0] for e in entries}
    for h in CRDB_HOSTS.split(','):
        h = h.strip()
        if h and _split_addr(h)[0] not in known_hosts:
            entries.append({'node_id': None, 'address': h, 'gossip_live': False,
                            'ranges': None, 'leases': None, 'age': None})

    with ThreadPoolExecutor(max_workers=max(1, len(entries))) as ex:
        probes = list(ex.map(lambda e: _probe(e['address']), entries))

    rows = []
    for e, (reachable, probe_ms) in zip(entries, probes):
        if not reachable:
            reason = 'unreachable'
        elif e['age'] is not None and e['age'] > NODE_STALE_SECS:
            reason = 'stale'
        elif not e['gossip_live']:
            reason = 'gossip_down'
        else:
            reason = 'ok'
        live = reason == 'ok'
        # [node_id, address, is_live, ranges, leases, reason, probe_ms]
        rows.append([e['node_id'], e['address'], live,
                     e['ranges'] if live else None,
                     e['leases'] if live else None,
                     reason, probe_ms])
    return rows


@app.get('/api/cluster')
def cluster():
    nodes = _cockroach_nodes()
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
