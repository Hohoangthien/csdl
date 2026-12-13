# Lệnh setup từng máy (5 máy thật — `docker-compose.yml`)

Cả nhóm: **cùng** `ips.env` (IP Tailscale). Mỗi máy: `merge-env` → `docker compose config` → `up` đúng service.

**Thứ tự bật:** M3 → M2 + M4 → M1 → M5 → **M2** `init` + `seed.sql` → **M1** `restart app`

## Bước chung (mỗi máy, đổi `N`)

```powershell
cd C:\bank-lab
.\merge-env.ps1 -Machine N
docker compose config | Select-String advertise-addr
docker compose ps
```

---

## M3 (C) — bật **trước**

```powershell
.\merge-env.ps1 -Machine 3
docker compose up -d --build crdb redis_master sentinel redis_exporter
docker compose exec redis_master redis-cli ping
docker compose exec redis_master redis-cli info replication
```

---

## M2 (B)

```powershell
.\merge-env.ps1 -Machine 2
docker compose up -d --build crdb redis_replica sentinel redis_exporter
docker compose exec redis_replica redis-cli info replication
```

**Chỉ trên M2, sau khi cả 5 máy đã `crdb` running (một lần):**

```powershell
docker compose exec crdb ./cockroach init --insecure
docker compose exec crdb ./cockroach node status --insecure
Get-Content seed.sql | docker compose exec -T crdb ./cockroach sql --insecure
```

---

## M4 (D)

```powershell
.\merge-env.ps1 -Machine 4
docker compose up -d --build crdb redis_replica sentinel redis_exporter
```

---

## M1 (A)

```powershell
.\merge-env.ps1 -Machine 1
docker compose up -d --build crdb app
```

Sau M2 seed xong:

```powershell
docker compose restart app
```

---

## M5 (E)

```powershell
.\merge-env.ps1 -Machine 5
docker compose up -d --build crdb prom_config prometheus grafana watcher
```

---

## Kiểm tra kết nối

```powershell
Test-NetConnection <M3_IP> -Port 6379
docker compose exec sentinel redis-cli -p 26379 sentinel master mymaster
docker compose exec crdb ./cockroach node status --insecure
```

Chi tiết: `README.md`, Word `Huong_dan_cai_dat_5_may.docx`.

---

## Drop DB + nạp lại `seed.sql` (đổi dữ liệu mẫu, tên khách mới)

**Không** chạy lại `cockroach init`. Cụm 5 nút vẫn phải `node status` đủ 5.

### WSL (khuyến nghị nếu PowerShell báo `docker : not recognized`)

Mở **Ubuntu/WSL**, bật **Docker Desktop** (tích *Use the WSL 2 based engine*). Repo Windows `D:\bank-lab-5nodes` → trong WSL là `/mnt/d/bank-lab-5nodes`.

**Một lệnh (local5):**

```bash
cd /mnt/d/bank-lab-5nodes
chmod +x scripts/reseed.sh
./scripts/reseed.sh local5
```

**Tay từng bước (local5):**

```bash
cd /mnt/d/bank-lab-5nodes
DC="docker compose -f docker-compose.local5.yml"

$DC exec -T crdb1 ./cockroach sql --insecure < scripts/drop_bank.sql
$DC exec -T crdb1 ./cockroach sql --insecure < seed.sql
$DC exec crdb1 ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 5;"
$DC exec redis1 redis-cli FLUSHDB
$DC restart app
```

Kiểm tra Docker trong WSL: `docker version` (phải chạy được trước khi reseed).

### Một lệnh (PowerShell — cần `docker` trong PATH)

**Local5 (một máy):**

```powershell
cd D:\bank-lab-5nodes
.\scripts\reseed.ps1 -Mode local5
```

**5 máy thật** (chạy trên **M2**, đã `merge-env -Machine 2`):

```powershell
cd C:\bank-lab
.\scripts\reseed.ps1 -Mode 5may -Machine 2
```

Sau đó trên **M3**: `docker compose exec redis_master redis-cli FLUSHDB`  
Trên **M1**: `docker compose restart app`

### Tay từng bước

**Local5:**

```powershell
cd D:\bank-lab-5nodes
Get-Content .\scripts\drop_bank.sql | docker compose -f docker-compose.local5.yml exec -T crdb1 ./cockroach sql --insecure
Get-Content .\seed.sql | docker compose -f docker-compose.local5.yml exec -T crdb1 ./cockroach sql --insecure
docker compose -f docker-compose.local5.yml exec crdb1 ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 5;"
docker compose -f docker-compose.local5.yml exec redis1 redis-cli FLUSHDB
docker compose -f docker-compose.local5.yml restart app
```

**5 máy (M2):**

```powershell
cd C:\bank-lab
.\merge-env.ps1 -Machine 2
Get-Content .\scripts\drop_bank.sql | docker compose exec -T crdb ./cockroach sql --insecure
Get-Content .\seed.sql | docker compose exec -T crdb ./cockroach sql --insecure
docker compose exec crdb ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 5;"
```

Nạp `seed.sql` ~200k tài khoản có thể mất **vài phút**.