#!/usr/bin/env bash
M2="${1:-100.90.107.68}"
for p in 26257 8080 6379 26379; do
  if timeout 2 bash -c "echo >/dev/tcp/127.0.0.1/${p}" 2>/dev/null; then
    loc=OK
  else
    loc=FAIL
  fi
  if timeout 2 bash -c "echo >/dev/tcp/${M2}/${p}" 2>/dev/null; then
    ts=OK
  else
    ts=FAIL
  fi
  printf "port %-5s 127.0.0.1=%-4s  %s=%s\n" "$p" "$loc" "$M2" "$ts"
done