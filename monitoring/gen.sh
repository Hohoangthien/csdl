#!/bin/sh
cat > /out/prometheus.yml <<EOT
global:
  scrape_interval: 5s
scrape_configs:
  - job_name: cockroachdb
    metrics_path: /_status/vars
    static_configs:
      - targets: ['${M1_IP}:8080','${M2_IP}:8080','${M3_IP}:8080','${M4_IP}:8080','${M5_IP}:8080']
  - job_name: redis
    static_configs:
      - targets: ['${M2_IP}:9121','${M3_IP}:9121','${M4_IP}:9121']
  - job_name: windows
    static_configs:
      - targets: ['${M1_IP}:9182','${M2_IP}:9182','${M3_IP}:9182','${M4_IP}:9182','${M5_IP}:9182']
EOT
echo "prometheus.yml da duoc tao"
