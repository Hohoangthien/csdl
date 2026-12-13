# Thi nghiem 7: tranh chap giao dich. Cach dung: python contention.py <so_client> [giay]
import os, sys, time, threading, requests
BASE = os.environ.get('API_URL', 'http://localhost:8000')
clients = int(sys.argv[1]) if len(sys.argv) > 1 else 2
duration = int(sys.argv[2]) if len(sys.argv) > 2 else 60
ids = requests.get(BASE + '/api/sample_ids', params={'n': 2}).json()['ids']
SRC, DST = ids[0], ids[1]
ok = retries = errors = 0
lock = threading.Lock()


def worker(stop):
    global ok, retries, errors
    while time.time() < stop:
        r = requests.post(BASE + '/api/transfer', params={'src': SRC, 'dst': DST, 'amount': '1'})
        with lock:
            if r.status_code == 200:
                ok += 1
                retries += r.json().get('retries', 0)
            else:
                errors += 1


stop = time.time() + duration
ts = [threading.Thread(target=worker, args=(stop,)) for _ in range(clients)]
[t.start() for t in ts]
[t.join() for t in ts]
print('clients', clients, 'tps', round(ok / duration, 1), 'retry', retries, 'loi', errors)
