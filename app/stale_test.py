# Thi nghiem 3 (phan Redis): doc cu tu replica sau khi ghi vao master
import os, redis
m = redis.Redis(os.environ['MASTER_IP'], 6379, decode_responses=True)
r = redis.Redis(os.environ['REPLICA_IP'], 6379, decode_responses=True)
stale = 0
N = 1000
for i in range(N):
    m.set('t', i)
    if r.get('t') != str(i):
        stale += 1
print('doc cu:', stale, '/', N)
