# -*- coding: utf-8 -*-
"""Generate Huong_dan_cai_dat_5_may.docx aligned with bank-lab-5nodes."""
from docx import Document
from docx.shared import Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH

import os as _os

_ROOT = _os.path.abspath(_os.path.join(_os.path.dirname(__file__), '..'))
OUT = _os.path.join(_ROOT, 'docs', 'Huong_dan_cai_dat_5_may.docx')


def add_code(doc, text):
    p = doc.add_paragraph()
    run = p.add_run(text.strip())
    run.font.name = "Consolas"
    run.font.size = Pt(9)


def main():
    doc = Document()
    t = doc.add_paragraph("ĐẠI HỌC CẦN THƠ – KHOA HỆ THỐNG THÔNG TIN")
    t.alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph("HƯỚNG DẪN CÀI ĐẶT VÀ KẾ HOẠCH THỰC HIỆN").alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph(
        "Hệ thống CSDL phân tán CockroachDB + Redis trên 5 máy Windows (gói bank-lab-5nodes)"
    ).alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph("Cơ sở dữ liệu nâng cao – CTH574T").alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph(
        "Phiên bản tài liệu: 2.1 – Khớp docker-compose.yml + bảng lệnh từng máy (M1–M5)"
    ).alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_paragraph(
        "Nhóm: [số nhóm] – Ngày: [dd/mm/yyyy]\n"
        "Gồm: kế hoạch, cài đặt chung, 5 hướng dẫn theo vai trò A–E (M1–M5), tích hợp, xử lý sự cố."
    )

    doc.add_heading("Phần 1. Kế hoạch tổng thể", level=1)
    doc.add_heading("1.1. Mục tiêu và cách dùng tài liệu", level=2)
    doc.add_paragraph(
        "Tài liệu hướng dẫn 5 máy Windows nối Tailscale, mỗi máy chạy đúng vai trò bằng "
        "một bộ mã chung bank-lab-5nodes: một docker-compose.yml, không tách thư mục crdb/redis riêng. "
        "Mỗi người đọc Phần 1, Phần 2 và phần vai trò của mình (A–E = M1–M5), sau đó cả nhóm làm Phần 8."
    )

    doc.add_heading("1.2. Sơ đồ 5 máy và phân vai", level=2)
    table = doc.add_table(rows=6, cols=5)
    hdr = ["Máy", "Vai trò", "CockroachDB", "Redis", "Thành phần chính"]
    for i, h in enumerate(hdr):
        table.rows[0].cells[i].text = h
    rows = [
        ("M1", "A – Ứng dụng", "Nút n1", "—", "Container crdb + app (FastAPI, index/cluster/accounts.html)"),
        ("M2", "B – Dữ liệu CRDB", "Nút n2 (init + seed)", "Replica + Sentinel + exporter", "init cụm, nạp seed.sql"),
        ("M3", "C – Redis master", "Nút n3", "Master + Sentinel + exporter", "Bật Redis trước cả nhóm"),
        ("M4", "D – Hỗ trợ / báo cáo", "Nút n4", "Replica + Sentinel + exporter", "Thí nghiệm, ảnh báo cáo"),
        ("M5", "E – Giám sát", "Nút n5", "—", "prom_config, Prometheus, Grafana, watcher; windows_exporter trên Windows"),
    ]
    for r, data in enumerate(rows, 1):
        for c, val in enumerate(data):
            table.rows[r].cells[c].text = val

    doc.add_heading("1.3. Bảng quy ước chung (cả nhóm thống nhất trước khi cài)", level=2)
    doc.add_paragraph(
        "Thư mục dự án trên mọi máy (giống hệt nhau): C:\\bank-lab hoặc D:\\bank-lab-5nodes sau khi giải nén bank-lab-5nodes.zip."
    )
    items = [
        "IP Tailscale: M1_IP … M5_IP trong ips.env (tailscale ip -4), một bộ chung commit/copy sang 5 máy.",
        "Tệp vai trò: m1.env … m5.env; ghép .env: PowerShell .\\merge-env.ps1 -Machine N hoặc Get-Content ips.env, mN.env | Set-Content -Encoding ascii .env",
        "Image CRDB: cockroachdb/cockroach:${CRDB_VERSION} (mặc định v24.3.0 trong ips.env). Image Redis: redis:7.",
        "Tên container: crdb, redis, sentinel, redis_exporter, app, watcher, prom_config, prometheus, grafana.",
        "DB: bank, user root, --insecure trong tailnet. Sentinel: mymaster, quorum 2; Sentinel trên M2, M3, M4.",
        "Locality: NODE_NAME=n1 … n5 trong mX.env. Cổng: SQL 26257; Console 8080; Redis 6379; Sentinel 26379; "
        "redis_exporter 9121; windows_exporter 9182; API 8000; Prometheus 9090; Grafana 3000.",
        "Không sửa docker-compose.yml trên từng máy. Không chạy cockroach init hai lần. Chỉ M2 nạp seed.sql khi cụm đủ 5 nút.",
    ]
    for it in items:
        doc.add_paragraph(it, style="List Bullet")

    doc.add_heading("1.4–1.5. Lịch 14 ngày và quy tắc làm việc", level=2)
    doc.add_paragraph(
        "Giữ nguyên kế hoạch trong bản 1.0 của nhóm: ngày 1 Phần 2; ngày 2 cụm CRDB; ngày 2–3 Redis; "
        "ngày 3–5 schema/seed trên M2; ngày 4–6 app trên M1; ngày 6–7 watcher; ngày 9–11 thí nghiệm. "
        "Cập nhật: không cần viết lại main.py — dùng sẵn trong app/; không cần ids.csv — dùng /api/sample_ids hoặc accounts.html."
    )

    doc.add_heading("Phần 2. Cài đặt chung (cả 5 máy)", level=1)
    doc.add_paragraph("Làm theo thứ tự; mỗi bước có điểm kiểm tra.")
    steps = [
        "Bật ảo hóa (VT-x/AMD-V), cài WSL2 (wsl --install), khởi động lại nếu cần.",
        "Cài Docker Desktop, backend WSL2, chờ Engine running.",
        "Cài Tailscale, cùng tailnet; đặt tên máy gợi nhớ (vd. lab-m1 … lab-m5).",
        "Tường lửa (PowerShell Admin) — mở cổng lab:",
    ]
    for s in steps:
        doc.add_paragraph(s, style="List Number")
    add_code(
        doc,
        "New-NetFirewallRule -DisplayName 'DB Lab' -Direction Inbound -Protocol TCP `\n"
        "  -LocalPort 26257,8080,6379,26379,9121,9182,8000,3000,9090 -Action Allow -Profile Any",
    )
    doc.add_paragraph("Giới hạn RAM WSL2: C:\\Users\\<user>\\.wslconfig (memory=4GB hoặc 6GB).", style="List Number")
    doc.add_paragraph(
        "Giải nén bank-lab-5nodes vào C:\\bank-lab (hoặc đường dẫn thống nhất). Cấu trúc chính:",
        style="List Number",
    )
    add_code(
        doc,
        "ips.env  m1.env … m5.env  docker-compose.yml  seed.sql  README.md\n"
        "app/ (main.py, watcher.py, bench.py, static/, Dockerfile)\n"
        "monitoring/gen.sh",
    )
    doc.add_paragraph(
        "Cả nhóm điền IP thật vào ips.env. Mỗi máy tạo .env (merge-env.ps1 -Machine 1..5). "
        "Chạy: docker compose config — kiểm tra --advertise-addr= IP Tailscale máy đó; NODE_IP không được trống.",
        style="List Number",
    )

    doc.add_heading("2.2. Điểm kiểm tra chung", level=2)
    for line in [
        "docker run hello-world → Hello from Docker!",
        "docker compose version → Compose v2",
        "tailscale status → 5 máy connected",
        "ping / Test-NetConnection tới IP các máy (sau khi crdb up: cổng 26257)",
    ]:
        doc.add_paragraph(line, style="List Bullet")

    doc.add_heading("2.3. Bảng lệnh kết nối từng máy (copy theo đúng node)", level=2)
    doc.add_paragraph(
        "Cả nhóm dùng chung một thư mục bank-lab-5nodes và một ips.env (IP Tailscale). "
        "Mỗi máy chỉ khác bước merge-env và lệnh docker compose up. "
        "CockroachDB các nút tự join qua --join=M1_IP,M2_IP,M3_IP (trong docker-compose.yml). "
        "Redis replica trên M2/M4 trỏ master tới M3_IP. App trên M1 đọc CRDB_HOSTS (5 IP) và SENTINELS (M2,M3,M4)."
    )
    doc.add_paragraph("Thứ tự bật lần đầu (quan trọng): M3 → M2 và M4 (song song) → M1 → M5 → M2 init+seed → M1 restart app.")

    tbl = doc.add_table(rows=6, cols=5)
    h2 = ["Máy", "Vai trò", "Lệnh ghép .env", "Lệnh START (PowerShell, trong thư mục lab)", "Kiểm tra kết nối"]
    for i, h in enumerate(h2):
        tbl.rows[0].cells[i].text = h
    rows_cmds = [
        (
            "M3",
            "C – Redis master",
            ".\\merge-env.ps1 -Machine 3",
            "docker compose up -d --build crdb redis_master sentinel redis_exporter",
            "docker compose ps\n"
            "docker compose exec redis_master redis-cli ping\n"
            "docker compose exec crdb ./cockroach node status --insecure  (sau khi đủ 5 máy)",
        ),
        (
            "M2",
            "B – CRDB + replica",
            ".\\merge-env.ps1 -Machine 2",
            "docker compose up -d --build crdb redis_replica sentinel redis_exporter",
            "docker compose exec redis_replica redis-cli info replication\n"
            "(master_link_status:up, master_host M3_IP)\n"
            "CHỈ M2 SAU KHI 5 NÚT CRDB UP:\n"
            "docker compose exec crdb ./cockroach init --insecure\n"
            "Get-Content seed.sql | docker compose exec -T crdb ./cockroach sql --insecure",
        ),
        (
            "M4",
            "D – replica",
            ".\\merge-env.ps1 -Machine 4",
            "docker compose up -d --build crdb redis_replica sentinel redis_exporter",
            "Giống M2 (info replication, master_link_status:up)",
        ),
        (
            "M1",
            "A – App",
            ".\\merge-env.ps1 -Machine 1",
            "docker compose up -d --build crdb app",
            "curl http://localhost:8000/api/cluster\n"
            "Sau seed trên M2: docker compose restart app\n"
            "Test-NetConnection <M2_IP> -Port 26257 (từ M1, container hoặc máy)",
        ),
        (
            "M5",
            "E – Monitor",
            ".\\merge-env.ps1 -Machine 5",
            "docker compose up -d --build crdb prom_config prometheus grafana watcher",
            "docker compose logs --tail=20 prom_config\n"
            "http://localhost:9090/targets",
        ),
    ]
    for r, data in enumerate(rows_cmds, 1):
        for c, val in enumerate(data):
            tbl.rows[r].cells[c].text = val

    doc.add_heading("2.4. Khối lệnh đầy đủ — dán vào từng máy", level=2)
    doc.add_paragraph("Trên MỌI máy (đổi số merge-env và lệnh up cho đúng node):")
    add_code(
        doc,
        "cd C:\\bank-lab\n"
        "# 1) Ghép cấu hình (thay 3 bằng 1,2,4,5 tùy máy)\n"
        ".\\merge-env.ps1 -Machine 3\n"
        "# 2) Xác nhận IP quảng bá đúng Tailscale máy này\n"
        "docker compose config | Select-String advertise-addr\n"
        "# 3) Bật container của vai trò (xem bảng 2.3)\n"
        "docker compose up -d --build crdb redis_master sentinel redis_exporter\n"
        "# 4) Trạng thái local\n"
        "docker compose ps",
    )
    doc.add_paragraph("Máy M3 (bật đầu tiên) — thay dòng up bằng:")
    add_code(doc, "docker compose up -d --build crdb redis_master sentinel redis_exporter")
    doc.add_paragraph("Máy M2:")
    add_code(doc, "docker compose up -d --build crdb redis_replica sentinel redis_exporter")
    doc.add_paragraph("Máy M4:")
    add_code(doc, "docker compose up -d --build crdb redis_replica sentinel redis_exporter")
    doc.add_paragraph("Máy M1:")
    add_code(doc, "docker compose up -d --build crdb app")
    doc.add_paragraph("Máy M5:")
    add_code(doc, "docker compose up -d --build crdb prom_config prometheus grafana watcher")

    doc.add_paragraph("Sau khi cả 5 máy đều có container crdb đang running — CHỈ trên máy M2:")
    add_code(
        doc,
        "docker compose exec crdb ./cockroach init --insecure\n"
        "docker compose exec crdb ./cockroach node status --insecure\n"
        "Get-Content seed.sql | docker compose exec -T crdb ./cockroach sql --insecure",
    )
    doc.add_paragraph("Trên máy M1 (sau seed):")
    add_code(doc, "docker compose restart app")

    doc.add_paragraph("Kiểm tra kết nối chéo (chạy trên máy bất kỳ đã có .env, ví dụ M1):")
    add_code(
        doc,
        "# Ping Tailscale\n"
        "Test-NetConnection <M3_IP> -Port 6379\n"
        "Test-NetConnection <M2_IP> -Port 26257\n"
        "# Sentinel (trên M2/M3/M4)\n"
        "docker compose exec sentinel redis-cli -p 26379 sentinel master mymaster\n"
        "# Cụm CRDB\n"
        "docker compose exec crdb ./cockroach node status --insecure",
    )

    doc.add_heading("Phần 3. Vai trò A – Ứng dụng (M1)", level=1)
    doc.add_paragraph("Người giữ M1. Phụ thuộc: M2 đã init + seed; M3 Redis master + Sentinel; M2/M4 Sentinel.")
    doc.add_paragraph("Các bước:", style="List Bullet")
    add_code(
        doc,
        "cd C:\\bank-lab\n"
        ".\\merge-env.ps1 -Machine 1\n"
        "docker compose config | Select-String advertise-addr\n"
        "docker compose up -d --build crdb app\n"
        "docker compose ps",
    )
    doc.add_paragraph(
        "Sau khi M2 nạp seed: docker compose restart app. "
        "Kiểm tra: http://<M1_IP>:8000 , /cluster.html , /accounts.html . "
        "API: GET /api/account/{id}?cache=true hai lần (lần 2 source redis nếu Sentinel/Redis OK). "
        "POST /api/transfer. Benchmark: docker compose run --rm tools python bench.py"
    )
    doc.add_paragraph(
        "Lưu ý: Ứng dụng chạy trong container app; biến CRDB_HOSTS và SENTINELS do compose inject. "
        "Nếu container không ra được Tailscale: thử socket từ app tới M2:26257; nếu fail, chạy Python trên Windows (README) và báo nhóm."
    )

    doc.add_heading("Phần 4. Vai trò B – CockroachDB và dữ liệu (M2)", level=1)
    add_code(
        doc,
        ".\\merge-env.ps1 -Machine 2\n"
        "docker compose up -d --build crdb redis_replica sentinel redis_exporter",
    )
    doc.add_paragraph(
        "Khi cả 5 máy đã có container crdb running (chỉ M2 làm, một lần):"
    )
    add_code(
        doc,
        "docker compose exec crdb ./cockroach init --insecure\n"
        "docker compose exec crdb ./cockroach node status --insecure\n"
        "Get-Content seed.sql | docker compose exec -T crdb ./cockroach sql --insecure",
    )
    doc.add_paragraph(
        "node status: 5 nút is_live true. SELECT count(*) FROM bank.accounts → 200000 (hoặc theo seed). "
        "Báo M1 restart app. Thí nghiệm 5/6: docker compose stop crdb trên máy bất kỳ theo hướng dẫn."
    )

    doc.add_heading("Phần 5. Vai trò C – Redis master (M3)", level=1)
    doc.add_paragraph("Bật trước toàn nhóm.")
    add_code(
        doc,
        ".\\merge-env.ps1 -Machine 3\n"
        "docker compose up -d --build crdb redis_master sentinel redis_exporter\n"
        "docker compose exec redis_master redis-cli ping\n"
        "docker compose exec redis_master redis-cli info replication",
    )
    doc.add_paragraph("Kết quả: PONG; role:master. Sau M2/M4 lên: connected_slaves:2.")

    doc.add_heading("Phần 6. Vai trò D – Hỗ trợ (M4)", level=1)
    add_code(
        doc,
        ".\\merge-env.ps1 -Machine 4\n"
        "docker compose up -d --build crdb redis_replica sentinel redis_exporter\n"
        "docker compose exec redis_replica redis-cli info replication",
    )
    doc.add_paragraph("master_link_status:up. Thí nghiệm 7: docker compose run --rm tools python contention.py 8 60")

    doc.add_heading("Phần 7. Vai trò E – Giám sát (M5)", level=1)
    doc.add_paragraph("Cài windows_exporter (MSI, cổng 9182) trên Windows — không nằm trong compose.")
    add_code(
        doc,
        ".\\merge-env.ps1 -Machine 5\n"
        "docker compose up -d --build crdb prom_config prometheus grafana watcher\n"
        "docker compose logs --tail=20 prom_config",
    )
    doc.add_paragraph(
        "Prometheus: http://<M5_IP>:9090/targets . Grafana: :3000 (admin/admin), data source http://prometheus:9090. "
        "watcher ghi Redis stream events — hiển thị trên M1 /cluster.html và /api/events."
    )

    doc.add_heading("Phần 8. Tích hợp và chạy thử toàn hệ thống", level=1)
    doc.add_paragraph("Thứ tự khởi động lần đầu:")
    for i, line in enumerate(
        [
            "M3: redis master + crdb + sentinel + exporter",
            "M2, M4: replica + crdb + sentinel + exporter (song song)",
            "M1: crdb + app (build)",
            "M5: crdb + prom_config → prometheus + grafana + watcher",
            "M2: init (một lần) + seed.sql",
            "M1: docker compose restart app",
        ],
        1,
    ):
        doc.add_paragraph(f"{i}. {line}", style="List Number")

    doc.add_paragraph("Bảng kiểm tra tích hợp:")
    checks = [
        "Mọi máy: docker compose ps — container vai trò đều running",
        "Bất kỳ máy: node status 5 nút live",
        "M3: redis info replication master + 2 slaves",
        "M2/M3/M4: sentinel master mymaster — num-slaves 2, quorum 2, IP master = M3",
        "M1: /api/cluster 5 nút; cache redis lần 2",
        "M5: targets cockroachdb + redis UP",
    ]
    for c in checks:
        doc.add_paragraph(c, style="List Bullet")

    doc.add_heading("Phần 9. Xử lý sự cố nhanh", level=1)
    troubles = [
        ("NODE_IP / advertise-addr trống", "Ghép lại .env; ghi thẳng NODE_IP= IP Tailscale máy đó."),
        ("Nút crdb không join", "Kiểm tra tường lửa 26257, ips.env đồng bộ, log docker compose logs crdb"),
        ("node status chỉ 1 nút", "Chưa init hoặc máy khác chưa up — chỉ M2 init một lần"),
        ("Sentinel master IP 172.x", "Sửa NODE_IP trong .env, force-recreate sentinel"),
        ("master_link_status down", "M3 chưa up, sai M3_IP, tường lửa 6379"),
        ("App luôn source cockroachdb", "Sentinel không tới được từ container; kiểm tra SENTINELS và Redis trên M2–M4"),
        ("prometheus.yml không tạo", "docker compose logs prom_config; ips.env thiếu IP"),
    ]
    for sym, fix in troubles:
        doc.add_paragraph(f"{sym}: {fix}")

    doc.add_paragraph(
        "\nPhụ lục: Lệnh dừng — docker compose down (từng máy). "
        "Xóa dữ liệu làm lại: docker compose down -v trên cả 5 máy (cả nhóm đồng ý), rồi init lại ở M2. "
        "Bản backup tài liệu 1.0: Huong_dan_cai_dat_5_may.docx.bak"
    )

    doc.save(OUT)
    print("Wrote", OUT)


if __name__ == "__main__":
    main()