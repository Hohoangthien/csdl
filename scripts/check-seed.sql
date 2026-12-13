SELECT full_name FROM bank.customers LIMIT 3;
SELECT count(*) AS customers FROM bank.customers;
SELECT count(*) AS accounts FROM bank.accounts;
-- COUNT giao dich rat cham (~2M):
-- SELECT count(*) AS transactions FROM bank.transactions;