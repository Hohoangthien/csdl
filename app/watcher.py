import os, time, requests
from redis.sentinel import Sentinel

API = os.environ.get('API_URL', 'http://localhost:8000/api/cluster')
SENTINELS = [(h.split(':')[0], int(h.split(':')[1])) for h in os.environ.get('SENTINELS', 'localhost:26379').split(',')]
sent = Sentinel(SENTINELS, socket_timeout=0.5)
rw = sent.master_for('mymaster', socket_timeout=0.5, decode_responses=True)


def log(kind, detail):
    print(time.strftime('%H:%M:%S'), kind, detail, flush=True)
    try:
        rw.xadd('events', {'type': kind, 'detail': detail}, maxlen=500)
    except Exception:
        pass


prev = None
api_ok = True
while True:
    try:
        d = requests.get(API, timeout=3).json()
        state = {'nodes': {n[0]: n[2] for n in d['cockroach']}, 'master': d['redis']['master']}
        if not api_ok:
            log('api', 'API hoat dong tro lai')
            api_ok = True
        if prev:
            for nid, live in state['nodes'].items():
                if prev['nodes'].get(nid) != live:
                    log('crdb_node', 'node %s live=%s' % (nid, live))
            if prev['master'] != state['master']:
                log('redis_master', 'master moi: %s' % state['master'])
        prev = state
    except Exception:
        if api_ok:
            log('api', 'khong goi duoc API cum')
            api_ok = False
    time.sleep(2)
