import os, time, random, requests
BASE = os.environ.get('API_URL', 'http://localhost:8000')
ids = requests.get(BASE + '/api/sample_ids', params={'n': 5000}).json()['ids']


def run(cache, n=1000):
    lat = []
    t_all = time.perf_counter()
    for _ in range(n):
        i = random.choice(ids)
        t = time.perf_counter()
        requests.get(BASE + '/api/account/' + i, params={'cache': str(cache).lower()})
        lat.append((time.perf_counter() - t) * 1000)
    total = time.perf_counter() - t_all
    lat.sort()
    print('cache=%s  p50=%.1f ms  p95=%.1f ms  rps=%.0f' % (cache, lat[n // 2], lat[int(n * 0.95)], n / total))


run(False)
run(True)
run(True)
