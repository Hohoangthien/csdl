# Thi nghiem 4: do thoi gian gian doan ghi khi dung Redis master
import os, time
from redis.sentinel import Sentinel
S = [(h.split(':')[0], int(h.split(':')[1])) for h in os.environ['SENTINELS'].split(',')]
s = Sentinel(S, socket_timeout=0.3)
rw = s.master_for('mymaster', socket_timeout=0.3)
down = None
print('dang theo doi, hay dung Redis master...', flush=True)
while True:
    try:
        rw.set('hb', time.time())
        if down:
            print('phuc hoi sau', round(time.time() - down, 2), 'giay', flush=True)
            down = None
    except Exception:
        if not down:
            down = time.time()
            print('ghi loi luc', time.strftime('%H:%M:%S'), flush=True)
    time.sleep(0.1)
