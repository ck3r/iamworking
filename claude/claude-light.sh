#!/usr/bin/env bash
# claude-light.sh - drive a fit-statUSB light from Claude Code (macOS / Linux).
# Same behavior as claude-light.ps1; see README.md.
#
#   claude-light.sh <statusline|working|waiting|idle|test|show> [--port PATH] [--dry-run]
#
# statusline : run as Claude Code's status line command (reads rate_limits on stdin,
#              checks status.claude.com, prints the status bar)
# working|waiting|idle : run from hooks
# test       : cycle through every color, 3 seconds each
# show       : print the status bar from saved state
#
# Needs: bash 3.2+, jq, curl. Works with macOS's built-in bash.

EVENT=${1:-}
shift || true
PORT_ARG=""
DRY=0
while [ $# -gt 0 ]; do
  case $1 in
    --port) PORT_ARG=${2:-}; shift 2 || shift ;;
    --dry-run) DRY=1; shift ;;
    *) shift ;;
  esac
done

case $EVENT in
  statusline|working|waiting|idle|test|show) ;;
  *) echo "usage: $0 <statusline|working|waiting|idle|test|show> [--port PATH] [--dry-run]" >&2; exit 2 ;;
esac

# ---- settings ---------------------------------------------------------------
color_cmd() {
  case $1 in
    outage)  echo 'B#FF0000-0200#000000-0020#0000FF-0200#000000-0020' ;;
    limit)   echo 'B#FF0000-0600#000000-0200' ;;
    waiting) echo 'B#FF6600-0600#000000-0200' ;;
    working) echo '#0000FF' ;;
    warning) echo '#FF2200' ;;
    idle)    echo '#00FF00' ;;
    reset)   echo 'B#FF0000-0100#00FF00-0100#0000FF-0100' ;;
  esac
}
ALL_COLORS="outage limit waiting working warning idle reset"
WARN_PCT=75
LIMIT_PCT=90
STATUS_TTL=60     # seconds between status.claude.com checks
PARTY_SEC=20      # how long the reset party lasts
REWRITE_SEC=300   # resend the current color this often anyway
STALE_SEC=900     # treat "working" older than this as idle
STATUS_URL='https://status.claude.com/api/v2/summary.json'
COMPONENT='Claude Code'

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
CONFIG_FILE="$SCRIPT_DIR/claude-light.config.json"
STATE_DIR=${CLAUDE_LIGHT_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/claude-light}
STATE_FILE="$STATE_DIR/state.json"
LOG_FILE="$STATE_DIR/claude-light.log"
LOCK_DIR="$STATE_DIR/lock"

mkdir -p "$STATE_DIR" 2>/dev/null

# ---- helpers ----------------------------------------------------------------
log() {
  printf '%s [%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$EVENT" "$*" >> "$LOG_FILE" 2>/dev/null
  # keep the log small
  if [ "$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)" -gt 262144 ]; then
    tail -n 500 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"
  fi
}

say() { [ "$EVENT" = statusline ] || [ "$EVENT" = show ] && printf '%s\n' "$1"; }

if ! command -v jq >/dev/null 2>&1; then
  log 'jq not found; install it (macOS 15+ has it built in, or: brew install jq / sudo apt install jq)'
  say 'claude-light: install jq'
  exit 0
fi

# Epoch seconds -> formatted local time (BSD date first, then GNU date).
fmt_time() { date -r "$1" "+$2" 2>/dev/null || date -d "@$1" "+$2" 2>/dev/null; }

release_lock() { rmdir "$LOCK_DIR" 2>/dev/null; }

take_lock() {
  i=0
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    i=$((i + 1))
    if [ $i -ge 50 ]; then
      # A crashed run can leave the lock behind; nothing holds it longer than a few seconds.
      log 'lock timeout; clearing stale lock'
      rmdir "$LOCK_DIR" 2>/dev/null
      mkdir "$LOCK_DIR" 2>/dev/null || return 1
      break
    fi
    sleep 0.1
  done
  trap release_lock EXIT
  return 0
}

read_state() {
  if [ -f "$STATE_FILE" ] && jq -e 'type == "object"' "$STATE_FILE" >/dev/null 2>&1; then
    cat "$STATE_FILE"
  else
    echo '{}'
  fi
}

save_state() {
  printf '%s\n' "$1" > "$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"
}

resolve_port() {
  if [ -n "$PORT_ARG" ]; then echo "$PORT_ARG"; return; fi
  if [ -n "${CLAUDE_LIGHT_PORT:-}" ]; then echo "$CLAUDE_LIGHT_PORT"; return; fi
  if [ -f "$CONFIG_FILE" ]; then
    p=$(jq -r '.port // empty' "$CONFIG_FILE" 2>/dev/null)
    if [ -n "$p" ]; then echo "$p"; return; fi
  fi
  p=$(printf '%s' "$STATE" | jq -r '.port // empty')
  if [ -n "$p" ] && [ -e "$p" ]; then echo "$p"; return; fi
  # Auto-detect: the single USB CDC device (macOS: cu.usbmodem*, Linux: ttyACM*).
  found=""
  n=0
  for d in /dev/cu.usbmodem* /dev/ttyACM*; do
    [ -e "$d" ] || continue
    found=$d
    n=$((n + 1))
  done
  if [ $n -eq 1 ]; then echo "$found"; return; fi
  if [ $n -gt 1 ]; then log "several USB serial devices found; set the port in claude-light.config.json"; fi
}

# send_light <command>; returns 0 only if it was written to the light.
send_light() {
  cmd=$1
  if [ $DRY -eq 1 ]; then log "DRYRUN -> $cmd"; return 1; fi
  p=$(resolve_port)
  if [ -z "$p" ]; then log "no port found; not sending $cmd"; return 1; fi
  if [ ! -e "$p" ]; then log "port $p does not exist"; STATE=$(printf '%s' "$STATE" | jq '.port = ""'); return 1; fi
  # Write in the background so a stuck device can't hang Claude Code.
  ( printf '%s\n' "$cmd" > "$p" ) 2>>"$LOG_FILE" &
  pid=$!
  i=0
  while kill -0 $pid 2>/dev/null && [ $i -lt 20 ]; do sleep 0.1; i=$((i + 1)); done
  if kill -0 $pid 2>/dev/null; then
    kill $pid 2>/dev/null
    log "write to $p timed out"
    return 1
  fi
  if wait $pid; then
    log "$p <- $cmd"
    STATE=$(printf '%s' "$STATE" | jq --arg p "$p" '.port = $p')
    return 0
  fi
  log "write to $p failed"
  STATE=$(printf '%s' "$STATE" | jq '.port = ""')
  return 1
}

update_service_status() {
  fetched=$(printf '%s' "$STATE" | jq '(.status.fetched_at // 0) | floor')
  [ $((NOW - fetched)) -lt $STATUS_TTL ] && return
  if body=$(curl -fsS -m 3 "$STATUS_URL" 2>/dev/null) &&
     st=$(printf '%s' "$body" | jq -c --arg c "$COMPONENT" --argjson now "$NOW" '{
          indicator: .status.indicator,
          description: .status.description,
          component: (first(.components[] | select(.name == $c) | .status) // "unknown"),
          fetched_at: $now }' 2>/dev/null) && [ -n "$st" ]; then
    STATE=$(printf '%s' "$STATE" | jq --argjson st "$st" '.status = $st')
  else
    log 'status check failed'
    # keep the old value, but retry no sooner than the TTL
    STATE=$(printf '%s' "$STATE" | jq --argjson now "$NOW" '
      .status = ((.status // {indicator: "unknown", description: "status unavailable", component: "unknown"}) + {fetched_at: $now})')
  fi
}

# ---- test mode --------------------------------------------------------------
if [ "$EVENT" = test ]; then
  take_lock || exit 0
  STATE=$(read_state)
  for c in $ALL_COLORS; do
    echo "$c  $(color_cmd "$c")"
    send_light "$(color_cmd "$c")"
    sleep 3
  done
  save_state "$(printf '%s' "$STATE" | jq '.last_cmd = ""')"   # force the real color next time
  exit 0
fi

# ---- main -------------------------------------------------------------------
INPUT='{}'
if [ ! -t 0 ]; then
  raw=$(cat)
  if [ -n "$raw" ]; then
    if printf '%s' "$raw" | jq -e 'type == "object"' >/dev/null 2>&1; then INPUT=$raw
    else log 'bad stdin json'; fi
  fi
fi

take_lock || { log 'could not take lock'; say 'claude-light: busy'; exit 0; }
STATE=$(read_state)
NOW=$(date +%s)

case $EVENT in
  statusline)
    STATE=$(jq -n --argjson s "$STATE" --argjson in "$INPUT" --argjson now "$NOW" \
                  --argjson warn "$WARN_PCT" --argjson party "$PARTY_SEC" '
      def window($old; $inc):
        if $inc != null then {pct: ($inc.used_percentage // 0), resets_at: ($inc.resets_at // 0)}
        elif $old != null and ($old.resets_at // 0) > 0 and $now >= $old.resets_at then {pct: 0, resets_at: 0}
        else $old end;
      ($s.five_hour) as $f
      | $s
      # window reset since we last looked, while usage was high -> celebrate
      | .party_until = (if $f != null and ($f.resets_at // 0) > 0 and $now >= $f.resets_at and ($f.pct // 0) >= $warn
                        then $now + $party else (.party_until // 0) end)
      | .five_hour = window($s.five_hour; $in.rate_limits.five_hour)
      | .seven_day = window($s.seven_day; $in.rate_limits.seven_day)')
    update_service_status
    ;;
  working|waiting|idle)
    STATE=$(printf '%s' "$STATE" | jq --arg a "$EVENT" --argjson now "$NOW" '.activity = $a | .activity_at = $now')
    ;;
esac

# Pick the color (highest priority first) and the 5-hour percentage.
read -r COLOR PCT <<EOF
$(printf '%s' "$STATE" | jq -r --argjson now "$NOW" --argjson warn "$WARN_PCT" \
     --argjson limit "$LIMIT_PCT" --argjson stale "$STALE_SEC" '
  (if .five_hour == null then 0
   elif (.five_hour.resets_at // 0) > 0 and $now >= .five_hour.resets_at then 0
   else (.five_hour.pct // 0) end) as $pct
  | (.status // {}) as $st
  | (if ($st.component == "partial_outage" or $st.component == "major_outage"
         or $st.indicator == "major" or $st.indicator == "critical") then "outage"
     elif $now < (.party_until // 0) then "reset"
     elif $pct >= $limit then "limit"
     elif .activity == "waiting" then "waiting"
     elif .activity == "working" and ($now - (.activity_at // 0)) < $stale then "working"
     elif $pct >= $warn then "warning"
     else "idle" end) as $c
  | "\($c) \($pct)"')
EOF

CMD=$(color_cmd "$COLOR")
LAST_CMD=$(printf '%s' "$STATE" | jq -r '.last_cmd // ""')
LAST_AT=$(printf '%s' "$STATE" | jq '(.last_write_at // 0) | floor')
if [ "$CMD" != "$LAST_CMD" ] || [ $((NOW - LAST_AT)) -ge $REWRITE_SEC ]; then
  if send_light "$CMD"; then
    STATE=$(printf '%s' "$STATE" | jq --arg c "$CMD" --argjson now "$NOW" '.last_cmd = $c | .last_write_at = $now')
  fi
fi
save_state "$STATE"

# ---- status bar -------------------------------------------------------------
if [ "$EVENT" = statusline ] || [ "$EVENT" = show ]; then
  out=""
  add() { if [ -z "$out" ]; then out=$1; else out="$out | $1"; fi; }
  model=$(printf '%s' "$INPUT" | jq -r '.model.display_name // empty')
  [ -n "$model" ] && add "$model"
  if [ "$(printf '%s' "$STATE" | jq '.five_hour != null')" = true ]; then
    resets=$(printf '%s' "$STATE" | jq '(.five_hour.resets_at // 0) | floor')
    txt=$(printf '5h %.0f%%' "$PCT")
    if [ "$resets" -gt "$NOW" ]; then
      mins=$(( (resets - NOW + 59) / 60 ))
      if [ $mins -lt 60 ]; then txt="$txt (resets in ${mins}m)"
      elif [ "$(fmt_time "$resets" %Y%m%d)" = "$(date +%Y%m%d)" ]; then txt="$txt (resets $(fmt_time "$resets" %H:%M))"
      else txt="$txt (resets $(fmt_time "$resets" '%a %H:%M'))"; fi
    fi
    add "$txt"
  fi
  seven=$(printf '%s' "$STATE" | jq -r 'if .seven_day != null and (.seven_day.resets_at // 0) > 0 then .seven_day.pct else empty end')
  [ -n "$seven" ] && add "$(printf '7d %.0f%%' "$seven")"
  st=$(printf '%s' "$STATE" | jq -r 'if .status == null then empty
        elif .status.component == "operational" and .status.indicator == "none" then "Claude OK"
        else "Claude: \(.status.description)" end')
  [ -n "$st" ] && add "$st"
  add "light: $COLOR"
  printf '%s\n' "$out"
fi
exit 0
