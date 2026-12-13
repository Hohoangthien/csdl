# Agent – triển khai một nút (5 máy)

Đọc đầy đủ quy trình trong tệp prompt gốc hoặc làm theo `README.md`. Tóm tắt bắt buộc:

1. **Dừng và hỏi** nếu `ips.env` còn `100.x.x.N` hoặc chưa biết máy này là M1–M5.
2. Ghép `.env`: `.\merge-env.ps1 -Machine <1-5>` (PowerShell).
3. `docker compose config` — kiểm tra `--advertise-addr=` và `COMPOSE_PROFILES`.
4. Khởi động: **M3 trước**, sau đó các máy khác; `docker compose up -d --build`.
5. Chỉ **M2**: `cockroach init` (một lần), `node status` đủ 5 nút, nạp `seed.sql` nếu chưa có dữ liệu.
6. **Không** `docker compose down -v`, không `init` hai lần, không sửa `docker-compose.yml` khi chưa được user đồng ý.

Báo cáo cuối: tóm tắt, việc đã làm, bảng kiểm tra với output thật, vấn đề còn lại, bước tiếp theo.