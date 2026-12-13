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