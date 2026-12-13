# Hướng dẫn phần mở rộng & thí nghiệm (báo cáo / demo)

Dùng khi **lab 5 máy đã chạy** (hoặc `docker-compose.local5.yml` để tập). Mọi lệnh `docker compose` dưới đây giả định **5 máy thật** và file `.env` đã ghép đúng vai trò máy đang chạy lệnh.

Trên **một máy bất kỳ** có thư mục lab + `.env` (IP từ `ips.env`):

```powershell
cd C:\bank-lab
docker compose run --rm tools python <script.py>
```

Service `tools` lấy biến từ `docker-compose.yml`: `API_URL`, `SENTINELS`, `MASTER_IP` (M3), `REPLICA_IP` (M2).

---

## 1. Giao diện web (mở rộng “tích hợp API / web”)

| URL | Việc làm | Ghi vào báo cáo |
|-----|----------|-----------------|
| `http://<M1_IP>:8000/` | Tra số dư (bật cache), chuyển tiền, EXPLAIN, thống kê chi nhánh | Ảnh JSON `source: cockroachdb` vs `redis` |
| `http://<M1_IP>:8000/accounts.html` | Danh sách + tìm tên/UUID; bật cache Redis | Ảnh `cache_status: hit` |
| `http://<M1_IP>:8000/cluster.html` | 5 nút CRDB + Redis + sự kiện | Ảnh 5 ô xanh |

**Demo slide (2–3 phút):** Lấy 3 ID mẫu → tra số dư 2 lần → chuyển tiền → mở cluster → chỉ `gateway_node` / nút live.

---

## 2. So sánh hiệu năng polyglot — `bench.py`

**Ý nghĩa:** Cùng một API đọc tài khoản; so CRDB (cache=false) vs Redis cache-aside (cache=true).

**Điều kiện:** M1 `app` chạy, M2 đã seed, Redis/Sentinel OK (cache hit được).

```powershell
cd C:\bank-lab
docker compose run --rm tools python bench.py
```

**Output mẫu:**

```text
cache=False  p50=... ms  p95=... ms  rps=...
cache=True   p50=... ms  p95=... ms  rps=...
cache=True   p50=... ms  p95=... ms  rps=...
```

**Bảng đưa vào báo cáo:**

| Chế độ | p50 (ms) | p95 (ms) | RPS | Nguồn dữ liệu |
|--------|----------|----------|-----|----------------|
| cache=false | … | … | … | CockroachDB |
| cache=true (lần 1) | … | … | … | CRDB + ghi Redis |
| cache=true (lần 2) | … | … | … | Redis |

**Đoạn giải thích (polyglot):** CRDB đảm bảo ACID và là nguồn chân lý; Redis chỉ cache đọc tạm (TTL 60s), giảm tải truy vấn điểm — **không** thay thế giao dịch ghi.

Chạy **3 lần** lấy trung bình nếu GV yêu cầu ổn định. Ghi rõ số request mặc định **1000** (sửa trong `bench.py` nếu cần).

---

## 3. Replication / failover

### 3.1 CockroachDB — mất nút (replication ranges)

**Ai làm:** Người giữ máy bị “tắt” (ví dụ M4).

```powershell
# Trên máy đó
docker compose stop crdb
```

**Quan sát:** M1 → `cluster.html` hoặc `/api/cluster`; M5 → `docker compose logs -f watcher` (sự kiện `crdb_node`).

**Trên máy còn CRDB (bất kỳ):**

```powershell
docker compose exec crdb ./cockroach node status --insecure
```

Bật lại: `docker compose start crdb`.

**Mở rộng thí nghiệm 6 (5 replica):** trên M2, một lần:

```powershell
docker compose exec crdb ./cockroach sql --insecure -e "ALTER DATABASE bank CONFIGURE ZONE USING num_replicas = 5;"
```

**Báo cáo:** Ảnh `node status` trước/sau stop; giải thích CRDB replicate **ranges**, quorum đa số bản sao.

### 3.2 Redis — replication + Sentinel

**Kiểm tra trước demo (M3):**

```powershell
docker compose exec redis_master redis-cli info replication
```

Kỳ vọng: `role:master`, `connected_slaves:2`.

**Sentinel (M2/M3/M4):**

```powershell
docker compose exec sentinel redis-cli -p 26379 sentinel master mymaster
```

Kỳ vọng: `num-slaves 2`, `num-other-sentinels 2`, IP master = M3.

### 3.3 Failover Redis — `failover_watch.py`

**Terminal 1** (máy có `.env`, thường M1 hoặc M4):

```powershell
docker compose run --rm tools python failover_watch.py
```

Script ghi heartbeat vào Redis; in `ghi loi luc` khi master không ghi được.

**Terminal 2:** Trên **máy đang là master** (thường M3):

```powershell
docker compose stop redis_master
```

*(Nếu profile là replica trên M2/M4: `docker compose stop redis_replica` khi master đã chuyển.)*

**Quan sát:** Terminal 1 in thời gian `phuc hoi sau X giay`; Sentinel bầu master mới; `cluster.html` có thể đổi địa chỉ master.

**Bật lại Redis trên M3** khi xong demo: `docker compose start redis_master`.

**Báo cáo:** Ảnh log failover_watch + `sentinel master mymaster` trước/sau; mô tả **failover tự động** (không bấm tay đổi config).

### 3.4 Đọc cũ trên replica — `stale_test.py`

**Ý nghĩa:** Replication bất đồng bộ — đọc từ replica có thể thấy giá trị cũ so với master.

```powershell
docker compose run --rm tools python stale_test.py
```

Output: `doc cu: X / 1000` — ghi **X** vào báo cáo; giải thích **eventual consistency** phía Redis replica (không dùng replica để đọc số dư chính thức trong app).

---

## 4. Tranh chấp ACID — `contention.py`

```powershell
docker compose run --rm tools python contention.py 8 60
```

Tham số: **8** client song song, **60** giây. In `tps`, `retry`, `loi`.

**Báo cáo:** Ảnh output; giải thích retry `SerializationFailure` trên CRDB khi nhiều giao dịch đụng cùng tài khoản.

---

## 5. Truy vấn phân tán (CRDB) — không cần script riêng

**Trên web M1:** nút **EXPLAIN thống kê** hoặc:

```powershell
curl "http://<M1_IP>:8000/api/explain?q=SELECT%20branch_id,count(*)%20FROM%20accounts%20GROUP%20BY%20branch_id"
```

**SQL shell (M2):**

```powershell
docker compose exec crdb ./cockroach sql --insecure
```

```sql
EXPLAIN ANALYZE SELECT branch_id, count(*) FROM accounts GROUP BY branch_id;
```

**Báo cáo:** Chụp plan có `distributed` / nhiều node — minh chứng **truy vấn phân tán**.

---

## 6. Phân tích CAP (viết trong báo cáo, ~1–2 trang)

Không có file code; dùng **kết quả thí nghiệm** ở trên. Gợi ý cấu trúc:

### 6.1 Phân vùng (P) — có

5 máy + Tailscale: mạng có thể **tách phân vùng** (tắt 1 máy). Đã demo: `stop crdb`, Redis failover.

### 6.2 CockroachDB

| Khía cạnh | Chọn hướng | Lý do trong lab |
|-----------|------------|-----------------|
| C + P | CP (ưu tiên nhất quán + chịu partition có giới hạn) | Giao dịch ACID; khi mất đa số replica range có thể không ghi được |
| A | Có **availability** khi còn quorum | 5 nút, mất 1 nút vẫn đọc/ghi được trong nhiều kịch bản |

Một câu: CRDB cố **cân bằng**; khi partition nghiêm trọng ưu tiên **nhất quán** hơn “luôn trả lời”.

### 6.3 Redis (cache + replica)

| Thành phần | CAP trong lab |
|------------|----------------|
| Cache master (`acc:*`) | **AP** hướng tới: ưu tiên **availability** và tốc độ; có thể **stale** (TTL, invalidate khi transfer) |
| Replica + Sentinel | **Failover** tăng **availability**; replica có **lag** (`stale_test.py`) → không đảm bảo **C** mạnh với master |

### 6.4 Polyglot tổng thể

- **Ghi tiền:** chỉ CRDB (C cao).
- **Đọc nhanh:** Redis (A + latency thấp, chấp nhận stale ngắn).
- **Sự kiện:** stream `events` — ghi bất đồng bộ, phục vụ quan sát.

Kết luận nhóm: **không một hệ thống một CAP** — polyglot để tối ưu từng nghiệp vụ.

---

## 7. Checklist nộp báo cáo / slide (mở rộng)

- [ ] Ảnh web: cache 2 lần + `source`
- [ ] Bảng `bench.py` (False vs True)
- [ ] Ảnh `node status` 5 nút + 1 lần stop crdb
- [ ] Log `failover_watch.py` + Sentinel trước/sau stop Redis master
- [ ] Số `stale_test.py` (doc cu / 1000)
- [ ] Output `contention.py` (retry)
- [ ] 1–2 trang CAP (mục 6)
- [ ] Slide: sơ đồ 5 máy A–E + luồng đọc cache / ghi CRDB

---

## 8. Lệnh `tools` với `local5` (tập trên một máy)

```powershell
cd D:\bank-lab-5nodes
$DC = "docker compose -f docker-compose.local5.yml"
$DC run --rm tools python bench.py
$DC run --rm tools python stale_test.py
$DC run --rm tools python failover_watch.py
```

*(Failover local5: `docker stop redis1` từ máy host, không phải service `redis_master`.)*