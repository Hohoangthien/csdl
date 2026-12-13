# Bộ cấu hình chung cho 5 máy (CockroachDB + Redis)

Một thư mục, một `docker-compose.yml` dùng cho cả 5 máy. Máy nào chạy gì do tệp vai trò (`m1.env` … `m5.env`) quyết định, không phải sửa compose.

**Hướng dẫn cài 5 máy:**  
- Bảng lệnh từng máy (Markdown): **[docs/LENH_TUNG_MAY.md](docs/LENH_TUNG_MAY.md)**  
- Word đầy đủ: [docs/Huong_dan_cai_dat_5_may.docx](docs/Huong_dan_cai_dat_5_may.docx) (mục **2.3–2.4** = lệnh kết nối M1–M5)  
- Tạo lại Word: `python scripts/build_huong_dan_docx.py`  
- **Mở rộng / thí nghiệm (bench, failover, CAP):** [docs/MO_RONG_HUONG_DAN.md](docs/MO_RONG_HUONG_DAN.md)
**Bộ này chưa được chạy thử trên 5 máy thật.** Bản một máy (`bank-lab-single`) đã chạy tốt và là nền của bộ này.

| Máy | Tệp vai trò | Chạy gì |
|---|---|---|
| M1 | `m1.env` | CockroachDB n1, Web 1 (app) |
| M2 | `m2.env` | CockroachDB n2, Redis replica, Sentinel, redis_exporter |
| M3 | `m3.env` | CockroachDB n3, Redis master, Sentinel, redis_exporter |
| M4 | `m4.env` | CockroachDB n4, Redis replica, Sentinel, redis_exporter |
| M5 | `m5.env` | CockroachDB n5, Prometheus, Grafana, watcher |

**Một máy vật lý gộp A + D + E (M1 + M4 + M5):** dùng `m-ade.env` — chỉ **một** container `crdb` (nút n1); IP của máy này ghi vào `M1_IP`, `M4_IP`, `M5_IP` trong `ips.env`. Vẫn cần `M2_IP` / `M3_IP` (và các nút CRDB còn lại) từ máy khác trong nhóm. Redis replica (vai trò D) chỉ hoạt động khi `M3_IP` trỏ đúng máy Redis master.

**Một máy — đủ 5 vai trò + 5 nút CRDB (WSL / test):** dùng `docker-compose.local5.yml` (xem mục dưới). Lab Tailscale thật vẫn dùng `docker-compose.yml`.

## Một máy: `docker-compose.local5.yml` (5 nút = đủ vai trò)

| Đúng / sai | Ý nghĩa |
|------------|---------|
| **5 nút CRDB** | Đủ **5 database node** (M1–M5 mỗi vai trò một container `crdb1`…`crdb5`). |
| **Đủ vai trò lab** | Có thêm **app** (M1), **Redis master + 2 replica + 3 Sentinel** (M2–M4), **Prometheus/Grafana/watcher** (M5) — tương đương cả bài, không cần Tailscale. |
| **Chỉ 3 nút** | Chưa đủ 5 vai trò CRDB; dùng local5 hoặc 3 máy thật với `docker-compose.yml`. |

Đặt alias (WSL/bash):

```bash
cd /mnt/d/bank-lab-5nodes
DC="docker compose -f docker-compose.local5.yml"
```

### Start từng vai trò (dạy / mô phỏng kết nối)

**M3 — Redis master (bật trước):**

```bash
$DC up -d crdb3 redis1 sentinel2 redis_exporter1
```

**M2 — replica + sentinel:**

```bash
$DC up -d crdb2 redis2 sentinel1 redis_exporter2
```

**M4 — replica + sentinel:**

```bash
$DC up -d crdb4 redis3 sentinel3 redis_exporter3
```

**M1 — app + nút n1:**

```bash
$DC up -d crdb1
$DC up -d --build app
```

**M5 — monitor + nút n5:**

```bash
$DC up -d crdb5 prometheus grafana watcher
```

Hoặc bật hết một lần: `$DC up -d --build`

### Init + dữ liệu (một lần, sau khi 5 `crdb*` đang chạy)

```bash
$DC exec crdb1 ./cockroach init --insecure
$DC exec crdb1 ./cockroach node status --insecure
cat seed.sql | $DC exec -T crdb1 ./cockroach sql --insecure
$DC restart app
```

Web: http://localhost:8000 · Console CRDB: http://localhost:8080 · Prometheus: http://localhost:9090

### Dừng theo vai trò

```bash
$DC stop app watcher grafana prometheus
$DC stop crdb1 crdb5
$DC stop sentinel1 sentinel2 sentinel3 redis_exporter1 redis_exporter2 redis_exporter3
$DC stop redis2 redis3 redis1
$DC stop crdb2 crdb3 crdb4
```

Làm sạch volume: `$DC down -v`

## Chuẩn bị (mọi máy)
1. Cài Docker Desktop và Tailscale, đăng nhập cùng một tailnet, mở tường lửa (xem hướng dẫn Word, Phần 2).
2. Chép thư mục này vào mỗi máy (zip hoặc Git), ví dụ `C:\bank-lab`.
3. **Cả nhóm cùng điền một bộ IP vào `ips.env`** (M1_IP … M5_IP, lấy bằng `tailscale ip -4`) và thống nhất `CRDB_VERSION`. Mọi máy phải có `ips.env` giống hệt nhau.
4. Tạo tệp `.env` cho máy mình (thay `2` bằng số máy 1–5):
   - Gộp A+D+E trên một máy: `.\merge-env.ps1 -Machine ade`
   - PowerShell (một vai trò): `.\merge-env.ps1 -Machine 2`
   - PowerShell (thủ công): `Get-Content ips.env, m2.env | Set-Content -Encoding ascii .env` (không dùng `>` trên PS 5 vì dễ ghi UTF-16)
   - bash/WSL: `cat ips.env m2.env > .env`
5. Kiểm tra giá trị đã nhận đúng: `docker compose config` — các dòng `--advertise-addr=` phải có IP thật, không còn trống.
   Nếu `NODE_IP` trống, mở `.env` và ghi thẳng IP của máy vào dòng `NODE_IP=`.

## Lệnh `start` theo vai trò (chỉ `docker-compose.yml`)

**Quy tắc:** Mỗi máy vật lý = **một** container `crdb` (một nút). Muốn **3 nút CRDB** thì cần **3 máy** (ví dụ M1 + M2 + M3), mỗi máy chạy đúng lệnh vai trò bên dưới. Cả nhóm dùng **chung** `ips.env` (IP Tailscale).

Thứ tự bật để Redis + CRDB join ổn định:

1. **M3** (Redis master)  
2. **M2**, **M4** (Redis replica) — có thể song song  
3. **M1** (app)  
4. **M5** (monitor) — khi M1 đã có API  

---

### Bước chung (trên từng máy, đổi số cho đúng)

PowerShell:

```powershell
cd D:\bank-lab-5nodes
.\merge-env.ps1 -Machine 3    # đổi 1–5 hoặc ade
docker compose config | Select-String advertise-addr
docker compose ps
```

WSL:

```bash
cd /mnt/d/bank-lab-5nodes
cat ips.env m3.env > .env      # đổi m1.env … m5.env
docker compose config | grep advertise-addr
```

`--advertise-addr` phải là IP Tailscale **của máy đang cấu hình**. Nếu `NODE_IP` trống, sửa trong `.env`.

---

### Vai trò M3 — nút n3 + Redis master (bật **đầu tiên**)

```bash
docker compose up -d --build crdb redis_master sentinel redis_exporter
docker compose ps
```

Kiểm tra Redis:

```bash
docker compose exec redis_master redis-cli ping
docker compose exec redis_master redis-cli info replication
```

(`role:master`)

---

### Vai trò M2 — nút n2 + Redis replica (sau M3)

```bash
docker compose up -d --build crdb redis_replica sentinel redis_exporter
docker compose ps
```

Kiểm tra nối master (`M3_IP` trong `ips.env`):

```bash
docker compose exec redis_replica redis-cli info replication
```

(`role:slave`, `master_link_status:up`)

---

### Vai trò M4 — nút n4 + Redis replica (sau M3)

Giống M2:

```bash
docker compose up -d --build crdb redis_replica sentinel redis_exporter
```

---

### Vai trò M1 — nút n1 + Web app

```bash
docker compose up -d --build crdb app
docker compose ps
```

Kiểm tra (từ M1 hoặc máy có Docker):

```bash
curl -s http://localhost:8000/api/cluster
```

---

### Vai trò M5 — nút n5 + giám sát

```bash
docker compose up -d --build crdb prom_config prometheus grafana watcher
docker compose ps
docker compose logs --tail=20 prom_config
```

---

### Gộp nhiều vai trò trên **một** máy (`m-ade.env`)

```bash
.\merge-env.ps1 -Machine ade
docker compose up -d --build crdb app redis_replica sentinel redis_exporter prom_config prometheus grafana watcher
```

Vẫn chỉ **một** container `crdb` trên máy đó.

---

### Thử **3 nút** CRDB (M1 + M2 + M3)

| Máy | Người giữ máy | Lệnh start |
|-----|----------------|------------|
| M3 | Bạn 1 | `docker compose up -d --build crdb redis_master sentinel redis_exporter` |
| M2 | Bạn 2 | `docker compose up -d --build crdb redis_replica sentinel redis_exporter` |
| M1 | Bạn 3 | `docker compose up -d --build crdb app` |

Sau khi **cả 3** container `crdb` đang `running`, **chỉ trên M2** (một lần):

```bash
docker compose exec crdb ./cockroach init --insecure
docker compose exec crdb ./cockroach node status --insecure
```

Phải thấy **3 dòng** node (hoặc 5 khi đủ cả nhóm), `is_live` = true.

Nạp dữ liệu (M2):

```bash
cat seed.sql | docker compose exec -T crdb ./cockroach sql --insecure
```

**M1:** `docker compose restart app`

Kiểm tra kết nối giữa các máy (PowerShell trên M1):

```powershell
Test-NetConnection <M2_IP> -Port 26257
Test-NetConnection <M3_IP> -Port 26257
```

---

### Dừng theo vai trò (trên từng máy)

```bash
docker compose stop crdb
# thêm tên service nếu cần, ví dụ: docker compose stop app
docker compose stop redis_master    # M3
docker compose stop redis_replica   # M2/M4
docker compose stop sentinel redis_exporter app watcher prometheus grafana
```

Dừng hết trên máy đó: `docker compose down`

## Kiểm tra
| Việc | Máy | Cách làm | Kết quả đúng |
|---|---|---|---|
| DB Console | bất kỳ | `http://<IP máy>:8080` | 5 nút Live |
| Sentinel | M2/M3/M4 | `docker compose exec sentinel redis-cli -p 26379 sentinel master mymaster` | `num-slaves 2`, `num-other-sentinels 2` |
| Web 1 | M1 | `http://<M1_IP>:8000` | Tra số dư, chuyển tiền được; lần 2 tra cùng id hiện `redis` |
| Trạng thái cụm | M1 | `http://<M1_IP>:8000/cluster.html` | 5 ô xanh, có Redis master |
| Prometheus | M5 | `http://<M5_IP>:9090/targets` | Target CockroachDB và Redis UP (target `windows` UP khi đã cài windows_exporter) |
| Grafana | M5 | `http://<M5_IP>:3000` (admin/admin) | Thêm data source Prometheus, URL `http://prometheus:9090` |
| Watcher | M5 | `docker compose logs -f watcher` | Có dòng sự kiện khi dừng nút |

## Chạy các thí nghiệm (trên máy bất kỳ có thư mục này và tệp `.env`)
Dùng service `tools`, không cần cài Python:
- Benchmark cache (thí nghiệm 2): `docker compose run --rm tools python bench.py`
- Đọc cũ ở Redis replica (thí nghiệm 3): `docker compose run --rm tools python stale_test.py`
- Failover Redis (thí nghiệm 4): `docker compose run --rm tools python failover_watch.py`, rồi trên máy đang là master chạy `docker compose stop redis_master` (hoặc `redis_replica` nếu master đã chuyển sang máy đó).
- Tranh chấp giao dịch (thí nghiệm 7): `docker compose run --rm tools python contention.py 8 60`
- Mất nút CockroachDB (thí nghiệm 5, 6): người giữ máy đó chạy `docker compose stop crdb`; bật lại bằng `docker compose start crdb`.
- Truy vấn cục bộ và phân tán (thí nghiệm 1, 3): trong SQL shell `docker compose exec crdb ./cockroach sql --insecure`, dùng `EXPLAIN ANALYZE` như trong hướng dẫn Word.
- 5 bản sao để chịu mất 2 nút: `docker compose exec crdb ./cockroach sql --insecure -e "ALTER DATABASE bank CONFIGURE ZONE USING num_replicas = 5;"`

## windows_exporter
Số đo CPU/RAM của **máy Windows thật** phải lấy bằng `windows_exporter` cài thẳng lên Windows (bản MSI, cổng 9182), vì container Linux chỉ thấy máy ảo của Docker. Không đóng gói vào compose.

## Điểm rủi ro cần kiểm chứng khi chạy thật
1. **Container ra mạng Tailscale:** ứng dụng và watcher chạy trong container phải kết nối được tới IP Tailscale của các máy khác. Thử: `docker compose exec app python -c "import socket; print(socket.create_connection(('<M2_IP>', 26257), 3))"`. Nếu không thông, chạy ứng dụng bằng Python venv trên máy (xem hướng dẫn Word, Phần 3) và báo lại để chỉnh.
2. **Sentinel và IP quảng bá:** nếu `sentinel master mymaster` hiện IP 172.x thì kiểm tra `NODE_IP` đã có giá trị.
3. **Biến `NODE_IP=${M2_IP}` trong tệp vai trò:** cần Docker Compose v2 hỗ trợ nội suy trong `.env`. Nếu `docker compose config` cho thấy trống, ghi thẳng IP.

## Dừng và làm lại
- Dừng: `docker compose down`
- Xóa dữ liệu để làm lại: `docker compose down -v` (trên cả 5 máy), rồi `up -d` và `init` lại ở M2.

## So với bản một máy (bank-lab-single)
Cùng mã và lược đồ; khác ở chỗ các nút tìm nhau bằng IP Tailscale thay vì tên host Docker, cổng chuẩn thay vì cổng map riêng, mỗi máy chỉ chạy phần của mình, và dữ liệu mẫu đầy đủ (200.000 tài khoản, 2.000.000 giao dịch).
