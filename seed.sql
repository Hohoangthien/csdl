-- Du lieu mau kich thuoc day du (200.000 tai khoan, 2.000.000 giao dich). May yeu: giam so trong generate_series.
CREATE DATABASE IF NOT EXISTS bank;
USE bank;
CREATE TABLE IF NOT EXISTS branches (id INT PRIMARY KEY, name STRING, city STRING);
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name STRING, branch_id INT REFERENCES branches(id),
  created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id), branch_id INT,
  balance DECIMAL(18,2) NOT NULL CHECK (balance >= 0),
  updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_account UUID, to_account UUID, amount DECIMAL(18,2),
  created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS accounts_branch_idx ON accounts (branch_id);
CREATE INDEX IF NOT EXISTS customers_full_name_idx ON customers (full_name);
CREATE INDEX IF NOT EXISTS transactions_from_idx ON transactions (from_account);
CREATE INDEX IF NOT EXISTS transactions_to_idx ON transactions (to_account);
CREATE INDEX IF NOT EXISTS transactions_created_idx ON transactions (created_at DESC);

INSERT INTO branches SELECT g, 'Chi nhanh ' || g::STRING, 'Thanh pho ' || g::STRING FROM generate_series(1,10) g;
-- Ten giong nguoi (ho + dem + ten); ~42k to hop — du cho 200k tai khoan, de tim bang "Nguyen Van", "Tran Thi", ...
INSERT INTO customers (full_name, branch_id)
SELECT
  concat(
    (ARRAY[
      'Nguyễn','Trần','Lê','Phạm','Hoàng','Huỳnh','Võ','Đặng','Bùi','Đỗ',
      'Ngô','Dương','Lý','Mai','Tô','Hồ','Đinh','Lương','Vũ','Trịnh',
      'Cao','Phan','Lưu','Tạ','Châu','Quách','La','Triệu','Đào','Thái'
    ])[1 + (g::INT % 30)],
    ' ',
    (ARRAY[
      'Văn','Thị','Đức','Ngọc','Minh','Thanh','Quốc','Hữu','Xuân','Kim',
      'Bảo','Gia','Thu','Hồng','Phương','Công','Đình','Như','Trúc','Anh'
    ])[1 + mod(div(g::INT, 30), 20)],
    ' ',
    (ARRAY[
      'An','Bình','Châu','Dũng','Giang','Hà','Khôi','Linh','Mai','Nam',
      'Phúc','Quân','Sơn','Tâm','Uyên','Vy','Tuấn','Hùng','Lan','Hải',
      'Khoa','Long','My','Nga','Oanh','Phong','Quyên','Sang','Thảo','Trang',
      'Vinh','Yến','Bảo','Chi','Đạt','Hiền','Khanh','Lộc','Nhân','Phát',
      'Quỳnh','Sinh','Tiến','Vân','Bằng','Cường','Đông','Hạnh','Kiên','Liên',
      'Nhung','Quang','Sỹ','Thắng','Ánh','Bích','Diệp','Gia','Hân','Kiệt',
      'Lam','Mạnh','Ngân','Phước','Quế','Thụy','Tùng','Xuyến','Tuệ','Khánh'
    ])[1 + mod(div(g::INT, 600), 60)]
  ),
  (g::INT % 10) + 1
FROM generate_series(1, 200000) AS g;
INSERT INTO accounts (customer_id, branch_id, balance)
  SELECT id, branch_id, (random()*100000000)::DECIMAL(18,2) FROM customers;
CREATE TABLE IF NOT EXISTS acc_idx AS SELECT id, row_number() OVER () AS n FROM accounts;
INSERT INTO transactions (from_account, to_account, amount)
SELECT f.id, t.id, (random()*1000000)::DECIMAL(18,2)
FROM generate_series(1, 2000000) AS g
JOIN acc_idx f ON f.n = (g::INT % 200000) + 1
JOIN acc_idx t ON t.n = ((g::INT * 7919) % 200000) + 1;

SET CLUSTER SETTING server.time_until_store_dead = '1m15s';
