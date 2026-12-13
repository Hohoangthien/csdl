# Lệnh setup — **5 máy thật** (WSL / bash)

Chỉ dùng cho lab **5 PC** + file `docker-compose.yml`. Mọi lệnh chạy trong **Ubuntu (WSL)** trên **đúng máy vật lý** (M1 chạy trên PC M1, M2 trên PC M2, …).  
Cần **Docker Desktop** trên Windows máy đó và bật **WSL integration** cho distro Ubuntu.

| Máy | Vai trò | Service Docker (profile) |
|-----|---------|---------------------------|
| **M1** | A — App Web + CRDB n1 | `crdb`, `app` |
| **M2** | B — CRDB n2 + Redis replica + Sentinel | `crdb`, `redis_replica`, `sentinel`, `exporter` |
| **M3** | C — CRDB n3 + Redis master + Sentinel | `crdb`, `redis_master`, `sentinel`, `exporter` |
| **M4** | D — CRDB n4 + Redis replica + Sentinel | `crdb`, `redis_replica`, `sentinel`, `exporter` |
| **M5** | E — CRDB n5 + Prometheus/Grafana/watcher | `crdb`, `monitor` |

**Thứ tự bật:** **M3** → **M2** và **M4** (song song được) → **M1** → **M5** → trên **M2**: `init` + `seed.sql` (một lần) → trên **M1**: `restart app`.

**Cấm:** `docker compose down -v`, chạy `cockroach init` **hai lần**, sửa `docker-compose.yml` khi chưa thống nhất nhóm.

---

## 0. Chuẩn bị trên cả 5 máy (làm trước khi `up`)

### 0.1 Cài & kiểm tra

Trên **mỗi** PC, mở WSL:

```bash
docker version
```

| Kết quả | Ý nghĩa |
|---------|---------|
| Hiện Client + Server | Docker OK — tiếp tục |
| `Cannot connect` | Mở Docker Desktop trên Windows; Settings → Resources → **WSL integration** → bật Ubuntu → trong PowerShell: `wsl --shutdown` → mở lại WSL |

### 0.2 Copy repo và đặt biến `REPO`

Cả nhóm cùng một bản mã (Git/zip), ví dụ `D:\bank-lab-5nodes` trên Windows:

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
```

Đổi `/mnt/d/...` nếu repo nằm ổ `C:` → `/mnt/c/bank-lab`, v.v.

### 0.3 `ips.env` — IP Tailscale **giống hệt** trên cả 5 máy

Trên **một** máy, sửa file `ips.env` (không commit IP thật lên Git công khai):

```bash
cd "$REPO"
nano ips.env
```

Mỗi dòng `M1_IP` … `M5_IP` = IP Tailscale của **đúng PC** (`tailscale ip -4` trên PC đó).  
**Copy cùng một file `ips.env`** sang M2, M3, M4, M5 (hoặc cùng commit nội bộ nhóm).

### 0.4 Script ghép `.env`

Một lần trên mỗi máy (hoặc sau mỗi lần pull code):

```bash
cd "$REPO"
chmod +x scripts/merge-env.sh scripts/reseed.sh
```

`merge-env.sh` gộp `ips.env` + `mN.env` → `.env` (Docker Compose đọc `.env`).

---

## 1. Bước chung trên máy `N` (N = 1…5)

Chạy **trên PC số N** trước mọi `docker compose up`:

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
```

### 1.1 Ghép file môi trường

```bash
./scripts/merge-env.sh N
```

| Tham số | Việc script làm |
|---------|------------------|
| `N` | Đọc `ips.env` + `mN.env` → ghi `.env` |
| | Kiểm tra không còn IP mẫu `100.x.x.N` |

Ví dụ trên **M3**: `./scripts/merge-env.sh 3` → trong `.env` có `COMPOSE_PROFILES=crdb,redis_master,sentinel,exporter`, `NODE_IP` = IP M3.

### 1.2 Kiểm tra cấu hình CRDB (quan trọng)

```bash
docker compose config | grep advertise-addr
```

| Kỳ vọng | Ý nghĩa |
|---------|---------|
| Một dòng `--advertise-addr=<IP_MÁY_HIỆN_TẠI>:26257` | Nút CRDB quảng bá đúng IP Tailscale — các máy khác join được |
| Sai IP / placeholder | Sửa `ips.env`, chạy lại `merge-env.sh` |

### 1.3 Xem container (trước/sau `up`)

```bash
docker compose ps
```

Liệt kê container thuộc profile máy này; trước `up` thường rỗng.

---

## 2. M3 (C) — bật **đầu tiên**

Redis **master** và Sentinel cần M3 sống trước M2/M4 replica.

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 3
```

### 2.1 Khởi động container

```bash
docker compose up -d --build crdb redis_master sentinel redis_exporter
```

| Service | Việc làm |
|---------|----------|
| `crdb` | Nút CockroachDB zone n3, lưu volume `crdb-data` |
| `redis_master` | Redis primary, AOF, port **6379** |
| `sentinel` | Giám sát master, port **26379** |
| `redis_exporter` | Metrics Redis, port **9121** |

### 2.2 Kiểm tra Redis master

```bash
docker compose exec redis_master redis-cli ping
```

Kỳ vọng: `PONG`.

```bash
docker compose exec redis_master redis-cli info replication
```

Kỳ vọng: `role:master`, không lỗi kết nối.

### 2.3 Kiểm tra CRDB (chưa init — bình thường)

```bash
docker compose exec crdb ./cockroach node status --insecure
```

Có thể báo cluster chưa init cho đến bước M2.

**Báo nhóm:** “M3 đã up, Redis PONG.”

---

## 3. M2 (B) — sau M3

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 2
```

### 3.1 Khởi động

```bash
docker compose up -d --build crdb redis_replica sentinel redis_exporter
```

| Service | Việc làm |
|---------|----------|
| `redis_replica` | Replica của `M3_IP:6379` (trong `m2.env` / `.env`) |
| `crdb` | Nút CRDB n2 |
| `sentinel`, `redis_exporter` | Giống vai trò trên M3 |

### 3.2 Kiểm tra replica

```bash
docker compose exec redis_replica redis-cli info replication
```

Kỳ vọng: `role:slave` (hoặc `role:replica`), `master_host` trỏ **M3**.

---

## 4. M4 (D) — song song với M2 (sau M3)

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 4
docker compose up -d --build crdb redis_replica sentinel redis_exporter
docker compose exec redis_replica redis-cli info replication
```

Giống M2; `master_host` cũng là M3.

---

## 5. M1 (A) — App + CRDB (sau M2, M4 đã `crdb` running)

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 1
```

### 5.1 Khởi động

```bash
docker compose up -d --build crdb app
```

| Service | Việc làm |
|---------|----------|
| `crdb` | Nút n1 |
| `app` | FastAPI + UI, port **8000** → `http://<M1_IP>:8000` (Tailscale/LAN) |

App kết nối CRDB qua `CRDB_HOSTS` (5 IP) và Redis qua Sentinel (M2, M3, M4).

**Chưa seed:** app có thể lỗi DB cho đến bước 6.

---

## 6. M5 (E) — Monitor (sau M1 đã `up`)

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 5
docker compose up -d --build crdb prom_config prometheus grafana watcher
```

| Service | Port / ghi chú |
|---------|----------------|
| `crdb` | Nút n5 |
| `prometheus` | **9090** |
| `grafana` | **3000** (admin/admin mặc định) |
| `prom_config` | Tạo file cấu hình Prometheus (chạy xong một lần) |
| `watcher` | Gọi API cluster trên M1 |

---

## 7. Chỉ trên M2 — `init` cluster + `seed.sql` (**một lần**)

Khi **cả 5 máy** đã `docker compose up` và container `crdb` **running** trên M1–M5:

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 2
```

### 7.1 Khởi tạo cluster CockroachDB

```bash
docker compose exec crdb ./cockroach init --insecure
```

| Kết quả | Ý nghĩa |
|---------|---------|
| `Cluster successfully initialized` | OK — **chỉ chạy một lần** trong đời cluster |
| Đã init rồi | **Không** init lại — chuyển bước 7.2 |

### 7.2 Kiểm tra đủ nút

```bash
docker compose exec crdb ./cockroach node status --insecure
```

Kỳ vọng: **5** dòng node `is_live` (hoặc đủ số nút CRDB nhóm triển khai).  
Nếu thiếu nút: kiểm tra Tailscale, firewall **26257**, `--advertise-addr` từng máy.

### 7.3 Nạp dữ liệu mẫu

```bash
docker compose exec -T crdb ./cockroach sql --insecure < seed.sql
```

| Nội dung seed | Ghi chú |
|---------------|---------|
| DB `bank`, ~200k TK, ~2M giao dịch | Có thể **vài phút** |
| Tên khách dạng **Nguyễn Văn An**, … | |

Kiểm tra nhanh:

```bash
docker compose exec crdb ./cockroach sql --insecure -e "USE bank; SELECT count(*) AS tk FROM accounts; SELECT count(*) AS gd FROM transactions; SELECT full_name FROM customers LIMIT 3;"
```

---

## 8. Chỉ trên M1 — restart app sau seed

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 1
docker compose restart app
```

App đọc lại pool DB/cache sau khi có bảng và dữ liệu.

Mở trình duyệt: `http://<M1_IP>:8000` (IP Tailscale máy M1).

---

## 9. Kiểm tra cuối (chạy trên máy có `crdb` + Sentinel, ví dụ M2)

### 9.1 Sentinel thấy Redis master

```bash
cd "$REPO"
./scripts/merge-env.sh 2
docker compose exec sentinel redis-cli -p 26379 sentinel master mymaster
```

Kỳ vọng: `ip` = **M3_IP**, `flags` có `master`.

### 9.2 CockroachDB

```bash
docker compose exec crdb ./cockroach node status --insecure
```

### 9.3 Mạng tới Redis master (từ M2 hoặc M1)

```bash
M3_IP=$(grep '^M3_IP=' "$REPO/ips.env" | cut -d= -f2)
nc -zv "$M3_IP" 6379
```

Kỳ vọng: `succeeded` / `open`.

### 9.4 Ứng dụng

- Chuyển tiền trên M1: `http://<M1_IP>:8000`
- Lịch sử GD, tài khoản, cụm: các tab trên UI
- Grafana: `http://<M5_IP>:3000`

---

## 10. Drop database `bank` + nạp lại `seed.sql`

**Không** chạy `cockroach init` lại. Cluster đã init giữ nguyên.

**Trên M2:**

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"
./scripts/merge-env.sh 2

docker compose exec -T crdb ./cockroach sql --insecure < scripts/drop_bank.sql
```

Xóa DB `bank` và dữ liệu bên trong (`CASCADE`).

```bash
docker compose exec -T crdb ./cockroach sql --insecure < seed.sql
```

Nạp lại từ đầu (vài phút).

```bash
docker compose exec crdb ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 5;"
```

**Trên M3** — xóa cache Redis (account/list/stats):

```bash
cd "$REPO"
./scripts/merge-env.sh 3
docker compose exec redis_master redis-cli FLUSHDB
```

**Trên M1** — restart app:

```bash
cd "$REPO"
./scripts/merge-env.sh 1
docker compose restart app
```

*(Tuỳ chọn: trên M2, `./scripts/reseed.sh 5may` chỉ thực hiện drop + seed trong container `crdb` local; vẫn cần FLUSHDB M3 + restart M1 như trên.)*

---

## 11. Lệnh hữu ích khác

### Rebuild app sau khi sửa code (M1)

```bash
cd "$REPO"
./scripts/merge-env.sh 1
docker compose up -d --build app
```

### Bench / stale test (máy bất kỳ có profile `tools`, sau app chạy)

```bash
cd "$REPO"
./scripts/merge-env.sh 1
docker compose run --rm tools python bench.py
```

### Xem log

```bash
docker compose logs -f app
docker compose logs -f crdb
```

---

## 12. Lỗi cổng đã bị chiếm (`Bind for 0.0.0.0:8080 failed`)

Thường gặp khi trên **cùng một PC** vẫn chạy **`docker-compose.local5.yml`** (crdb1 giữ **8080**, redis1 giữ **6379**, **26257**, v.v.) trong khi bạn `docker compose up` cho **5 máy thật**.

**Trên PC đóng vai M2 (hoặc M1…M5): chỉ chạy một bộ compose — không chạy local5 song song.**

```bash
export REPO=/mnt/d/bank-lab-5nodes
cd "$REPO"

# Dừng lab local5 (KHÔNG dùng down -v nếu muốn giữ volume local5)
docker compose -f docker-compose.local5.yml down

# Dọn lần up 5-máy bị lỗi dở
docker compose down

# Kiểm tra 8080 / 6379 / 26257 đã trống
ss -tln | grep -E '8080|6379|26257' || echo "OK - khong con listen"

# Chạy lại đúng vai trò máy (vi du M2)
./scripts/merge-env.sh 2
docker compose up -d --build crdb redis_replica sentinel redis_exporter
```

Xem container đang chiếm cổng: `docker ps --format 'table {{.Names}}\t{{.Ports}}' | grep -E '8080|6379'`.

---

## 13. Kiểm tra status từng role đã start chưa

### Trên **máy hiện tại** (container local)

**WSL:**

```bash
cd "$REPO"
./scripts/merge-env.sh N    # da chay truoc
chmod +x scripts/check-status.sh
./scripts/check-status.sh local
```

**Windows (PowerShell / CMD, không WSL):**

```powershell
cd D:\bank-lab-5nodes
.\merge-env.ps1 -Machine N
.\scripts\check-status.ps1 -Mode local
```

```cmd
merge-env.cmd 2
scripts\check-status.cmd local
```

Hoặc nhanh: `docker compose ps`

### Cả **5 máy** qua Tailscale (cổng TCP + app M1)

Đọc `ips.env`, ping cổng **26257 / 6379 / 8000 / 9090…** từ một máy bất kỳ trong nhóm (Tailscale bật):

```bash
./scripts/check-status.sh cluster
```

```powershell
.\scripts\check-status.ps1 -Mode cluster
```

```cmd
scripts\check-status.cmd cluster
```

**Cả hai:** `./scripts/check-status.sh all` hoặc `check-status.cmd` (mặc định `all`).

### CRDB đủ 5 nút (trên máy có `crdb` đã join cluster)

```bash
docker compose exec crdb ./cockroach node status --insecure
```

Kỳ vọng: 5 node `is_live=true` (sau `init`).

---

## 14. CRDB: `already been initialized` nhưng `node status` / `seed` timeout

| Thông báo | Ý nghĩa |
|-----------|---------|
| `cluster has already been initialized` | **Bình thường** — không chạy `init` lại. |
| `cannot dial server` / timeout | Nút CRDB trên máy đó **chưa vào cluster** (log: *unable to contact the other nodes*). |

**Nguyên nhân thường gặp:** Tailscale/firewall chặn **26257** giữa các máy (đặc biệt **M2 MSI**). Container `Up` nhưng gossip/SQL không ổn.

**M2 (MSI) + Docker trong WSL + Tailscale trên Windows:** trong WSL `ss -tlnp` thấy `0.0.0.0:26257` (đúng), nhưng probe **`100.90.x.x:26257` FAIL** vì Tailscale gắn trên **Windows**, cổng WSL chỉ forward ra **`127.0.0.1` trên Windows** (không phải do `local5`). `8080 OK` là ngoại lệ do stack chuyển tiếp khác — đừng `down/up` compose để sửa.

1. **Cách nhanh — portproxy** (PowerShell **Administrator** trên Windows):
2. **Cách lâu dài — WSL mirrored** (`%UserProfile%\.wslconfig`): `networkingMode=mirrored` → `wsl --shutdown` → mở lại WSL (Docker listen có thể ra được IP Tailscale; kiểm tra lại `probe-m2-ports.sh`).

Portproxy:

```powershell
cd D:\bank-lab-5nodes
.\scripts\fix-m2-docker-ports.ps1
bash ./scripts/probe-m2-ports.sh   # WSL: dong 100.90.x.x phai OK
```

**Trên từng máy (M1–M5)** — PowerShell Admin:

```powershell
New-NetFirewallRule -DisplayName "BankLab CRDB" -Direction Inbound -Protocol TCP -LocalPort 26257,8080 -Action Allow -Profile Any
```

**Trên M2 (WSL)** — thử ra ngoài:

```bash
nc -zv 100.69.9.103 26257    # M1
nc -zv 100.80.151.97 26257   # M3
```

Phải **succeeded**. Sau đó:

**M2 `Restarting (7)` / log `clock synchronization error`:** đồng bộ giờ Windows+WSL (`w32tm /resync`) là cách chuẩn. Lab không muốn NTP: `docker-compose.yml` đã có `--max-offset=5s` — **cả 5 máy** pull cùng file rồi `docker compose up -d --force-recreate crdb` (cùng lúc hoặc M3 trước).

```bash
docker compose restart crdb
sleep 15
docker compose exec crdb ./cockroach node status --insecure
```

**Nạp `seed.sql`:** chạy trên máy mà `node status` **đã OK** (thường **M1** hoặc **M3** sau khi mở firewall cả nhóm):

```bash
cd "$REPO"
./scripts/merge-env.sh 1   # hoac 3
docker compose exec -T crdb ./cockroach sql --insecure < seed.sql
```

Sau seed: M1 `restart app`, M3 `redis-cli FLUSHDB`. Cập nhật `docker-compose.yml` mới (`--join` đủ 5 IP) → mỗi máy `merge-env` + `docker compose up -d --force-recreate crdb`.

---

## 15. Bảng checklist nhóm

| Bước | Máy | Xong khi |
|------|-----|----------|
| 1 | M3 | `redis-cli ping` → PONG |
| 2 | M2, M4 | `info replication` → slave của M3 |
| 3 | M1 | `app` + `crdb` running |
| 4 | M5 | prometheus/grafana running |
| 5 | M2 | `init` OK, `seed.sql` xong, `node status` đủ nút |
| 6 | M1 | `restart app`, UI mở được |
| 7 | M3 | `FLUSHDB` sau reseed (nếu có) |

---

Tài liệu mở rộng: `README.md`, `docs/MO_RONG_HUONG_DAN.md`, `docs/Huong_dan_cai_dat_5_may.docx`.

*Lab một máy `docker-compose.local5.yml` — không nằm trong file này; dùng `scripts/reseed.sh local5` trên máy dev nếu cần.*