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
CREATE INDEX IF NOT EXISTS transactions_from_idx ON transactions (from_account);

INSERT INTO branches SELECT g, 'Chi nhanh ' || g::STRING, 'Thanh pho ' || g::STRING FROM generate_series(1,10) g;
INSERT INTO customers (full_name, branch_id) SELECT 'KH ' || g::STRING, (g % 10) + 1 FROM generate_series(1,200000) g;
INSERT INTO accounts (customer_id, branch_id, balance)
  SELECT id, branch_id, (random()*100000000)::DECIMAL(18,2) FROM customers;
CREATE TABLE IF NOT EXISTS acc_idx AS SELECT id, row_number() OVER () AS n FROM accounts;
INSERT INTO transactions (from_account, to_account, amount)
SELECT f.id, t.id, (random()*1000000)::DECIMAL(18,2)
FROM generate_series(1,2000000) g
JOIN acc_idx f ON f.n = (g % 200000) + 1
JOIN acc_idx t ON t.n = ((g * 7919) % 200000) + 1;

SET CLUSTER SETTING server.time_until_store_dead = '1m15s';
