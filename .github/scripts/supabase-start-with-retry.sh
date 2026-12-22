#!/usr/bin/env bash
# Task 45b: `supabase start`, retried only when a Supabase port is already in use.
#
# 54320-54329 sit inside Linux's ephemeral port range, so an outgoing
# connection on the runner can take 54322 before Postgres binds it. The
# workflow reserves the range first (net.ipv4.ip_local_reserved_ports); this
# covers what the reservation cannot: a socket that already holds a port.
#
# - "address already in use": show who holds 54320-54329, `supabase stop
#   --no-backup`, wait, try again (SUPABASE_START_TRIES in all, default 3).
# - Any other failure: exit at once with supabase's own exit status.
# - Out of tries: exit with the last failure's status.
#
# The calling step keeps its own ERR trap, which prints the tail of the log.
set -uo pipefail

tries="${SUPABASE_START_TRIES:-3}"
wait_seconds="${SUPABASE_START_RETRY_WAIT:-10}"
ports='( sport >= :54320 and sport <= :54329 )'
peer_ports='( sport >= :54320 and sport <= :54329 ) or ( dport >= :54320 and dport <= :54329 )'

show_port_users() {
  echo "--- listening sockets on 54320-54329 (sudo ss -ltnp) ---"
  sudo ss -ltnp "$ports" || true
  echo "--- connections using 54320-54329 (ss -tnp) ---"
  ss -tnp "$peer_ports" || true
}

for ((try = 1; try <= tries; try++)); do
  log="$(mktemp)"
  echo "supabase start: try ${try} of ${tries}"
  supabase start 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  if [ "$status" -eq 0 ]; then
    rm -f "$log"
    exit 0
  fi
  if ! grep -q 'address already in use' "$log"; then
    rm -f "$log"
    echo "::error::supabase start failed (exit ${status}) and it is not a port clash; not retrying."
    exit "$status"
  fi
  rm -f "$log"
  echo "::warning::supabase start try ${try} of ${tries}: a Supabase port (54320-54329) is already in use."
  show_port_users
  if [ "$try" -ge "$tries" ]; then
    echo "::error::supabase start still found a Supabase port in use after ${tries} tries."
    exit "$status"
  fi
  supabase stop --no-backup || true
  echo "waiting ${wait_seconds}s before the next try"
  sleep "$wait_seconds"
done
