#!/usr/bin/env bash
# Is the demo plant on this server ready for the demo scenario? Reads only: it changes nothing.
#
# It answers five questions before a demo:
#   1. the clock: the containers run on plant time (Asia/Riyadh) and agree with the host;
#   2. the live floor: people are clocked in today and the floor moved in the last minutes;
#   3. the records the scenario stands on are in their starting state (the tablet and NCR
#      scenes change data and run once per data load);
#   4. the records the scenes of the second demonstration name are there, and no
#      auto-schedule sequence is approved yet;
#   5. the AI chat assistant: whether this server holds a key, whether the plant keeps it
#      switched on, and whether it has answered a question here. It never prints the key
#      and never asks the model anything. A server without a key is a NOTE, not a FAIL:
#      the other scenes do not need it.
#
# Usage, on the server, from the application folder (/opt/swg360):
#   bash scripts/demo-check.sh
# Env (all optional):
#   PG_CONTAINER (swg-postgres-prod), API_CONTAINER (swg-api-prod), WEB_CONTAINER (swg-web-prod),
#   POSTGRES_USER / POSTGRES_DB (read from .env.hostinger when present, else swg_user / swg360),
#   DEMO_CHECK_PSQL: a full psql command to use instead of docker (local runs),
#   PLANT_TZ (Asia/Riyadh).
set -u

PG_CONTAINER="${PG_CONTAINER:-swg-postgres-prod}"
API_CONTAINER="${API_CONTAINER:-swg-api-prod}"
WEB_CONTAINER="${WEB_CONTAINER:-swg-web-prod}"
PLANT_TZ="${PLANT_TZ:-Asia/Riyadh}"

# A value of the env file, without quotes, a trailing comment or a Windows line end.
envval() { grep -E "^$1=" .env.hostinger 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r' | sed -e 's/[[:space:]]#.*$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
if [ -f .env.hostinger ]; then
  : "${POSTGRES_USER:=$(envval POSTGRES_USER)}"
  : "${POSTGRES_DB:=$(envval POSTGRES_DB)}"
fi
POSTGRES_USER="${POSTGRES_USER:-swg_user}"
POSTGRES_DB="${POSTGRES_DB:-swg360}"

pass=0; fail=0; warn=0
ok()   { pass=$((pass + 1)); printf '  \033[32mPASS\033[0m  %s\n' "$1"; }
bad()  { fail=$((fail + 1)); printf '  \033[31mFAIL\033[0m  %s\n' "$1"; }
note() { warn=$((warn + 1)); printf '  \033[33mNOTE\033[0m  %s\n' "$1"; }

# Every query runs in a read-only transaction: this script cannot change a record.
sql() {
  if [ -n "${DEMO_CHECK_PSQL:-}" ]; then
    PGOPTIONS='-c default_transaction_read_only=on' $DEMO_CHECK_PSQL -At -F '|' -v ON_ERROR_STOP=1 -c "$1" 2>&1
  else
    docker exec -e PGOPTIONS='-c default_transaction_read_only=on' "$PG_CONTAINER" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F '|' -v ON_ERROR_STOP=1 -c "$1" 2>&1
  fi
}
is() { # title, actual, expected
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (found: ${2:-nothing}, expected: $3)"; fi
}

echo
echo "SWG360 demo check, $(TZ=$PLANT_TZ date '+%A %d %b %Y %H:%M') plant time. Reads only."

# ── 1. the clock ────────────────────────────────────────────────────────────────────────
echo
echo "Clock and time zone"
if [ -z "${DEMO_CHECK_PSQL:-}" ]; then
  for c in "$API_CONTAINER" "$PG_CONTAINER" "$WEB_CONTAINER"; do
    off="$(docker exec "$c" date +%z 2>/dev/null || true)"
    if [ "$off" = "+0300" ]; then ok "$c runs on plant time (UTC+3): $(docker exec "$c" date '+%H:%M')"
    elif [ -z "$off" ]; then bad "$c is not running"
    else bad "$c runs on UTC$off, not on plant time (UTC+3)"; fi
  done
fi
drift="$(sql "select abs(round(extract(epoch from now()) - $(date +%s)))::int")"
case "$drift" in
  ''|*[!0-9]*) bad "the database did not answer: $drift" ;;
  *) if [ "$drift" -le 90 ]; then ok "the database clock agrees with the host (${drift} s apart)"; else bad "the database clock is ${drift} s away from the host"; fi ;;
esac
now_hm="$(TZ=$PLANT_TZ date +%H%M)"; now_hm=$((10#$now_hm))
dow="$(TZ=$PLANT_TZ date +%u)"   # 1 Monday … 7 Sunday; the plant works Sunday to Thursday
if [ "$dow" = 5 ] || [ "$dow" = 6 ]; then note "today is not a working day of the plant (Sunday to Thursday): the floor does not move"
elif [ "$now_hm" -lt 700 ]; then note "the shift starts at 07:00 plant time: the floor moves from then"
elif [ "$now_hm" -ge 1640 ]; then note "the floor stops moving at 16:40 and everyone clocks out at 17:00"
else ok "inside the shift (07:00 to 17:00); the floor moves until 16:40"; fi

# ── 2. the live floor ───────────────────────────────────────────────────────────────────
echo
echo "Live floor"
today="(date_trunc('day', now() at time zone '$PLANT_TZ') at time zone '$PLANT_TZ' at time zone 'UTC')"
n="$(sql "select count(*) from attendance where \"clockIn\" >= $today")"
if [ "${n:-0}" -gt 0 ] 2>/dev/null; then ok "$n people clocked in today"; else
  if [ "$now_hm" -ge 705 ] && [ "$dow" != 5 ] && [ "$dow" != 6 ]; then bad "nobody clocked in today: the live floor is not running (DEMO_FLOW off, or the data was not loaded)"; else note "nobody clocked in yet today"; fi
fi
age="$(sql "select coalesce(round(extract(epoch from (now() at time zone 'UTC') - max(\"updatedAt\")) / 60)::int, 99999) from panel_operations")"
if [ "$now_hm" -ge 710 ] && [ "$now_hm" -lt 1640 ] && [ "$dow" != 5 ] && [ "$dow" != 6 ]; then
  # The floor is looked at every five minutes, but a step only moves when its work is done:
  # half an hour without a move is normal, two hours is not.
  if [ "${age:-99999}" -le 30 ] 2>/dev/null; then ok "the floor moved ${age} minute(s) ago"
  elif [ "${age:-99999}" -le 120 ] 2>/dev/null; then note "no step moved on the floor for ${age} minutes: look at the shop floor page before the demo"
  else bad "the floor has not moved for ${age} minutes: the live floor is not running (start the api with DEMO_FLOW=on; this is not fixed by a data reload)"; fi
else note "last move of the floor: ${age} minute(s) ago"; fi

# ── 3. the records of the scenario ──────────────────────────────────────────────────────
echo
echo "Records the scenario stands on"
is "seven open jobs, 12552 to 12590" \
  "$(sql "select count(distinct \"jobNo\") || ' ' || min(\"jobNo\") || ' ' || max(\"jobNo\") from production_orders where \"deletedAt\" is null and \"jobNo\" is not null and status not in ('CLOSED','COMPLETED','CANCELLED')")" "7 12552 12590"
is "unit 12579M001 is in assembly at step 130" \
  "$(sql "select status || ' ' || \"currentOperationNo\" from panel_units where \"serialNo\"='12579M001'")" "IN_ASSEMBLY 130"
is "step 130 is in progress and step 140 has not started (tablet scene not played yet)" \
  "$(sql "select string_agg(po.\"opNo\" || ':' || po.status, ' ' order by po.\"opNo\") from panel_operations po join panel_units pu on pu.id = po.\"panelId\" where pu.\"serialNo\"='12579M001' and po.\"opNo\" in (130,140)")" "130:IN_PROGRESS 140:WAITING"
is "positions K1 and P1 of the unit are not scanned yet" \
  "$(sql "select count(*) from installed_components ic join panel_units pu on pu.id = ic.\"panelId\" where pu.\"serialNo\"='12579M001' and ic.\"removedAt\" is null and ic.position in ('K1','P1')")" "0"
is "the three scan labels are free: VD4-02018, REF615-M02018, PM55-M02018" \
  "$(sql "select count(*) from inventory_units where \"serialNo\" in ('VD4-02018','REF615-M02018','PM55-M02018') and status='AVAILABLE'")" "3"
is "the unit is not on hold and has no open NCR (quality scene not played yet)" \
  "$(sql "select (select count(*) from holds h join panel_units pu on pu.id = h.\"panelId\" where pu.\"serialNo\"='12579M001' and h.status='ACTIVE') + (select count(*) from ncrs n join panel_units pu on pu.id = n.\"panelId\" where pu.\"serialNo\"='12579M001' and n.status::text not in ('CLOSED','CANCELLED'))")" "0"
is "the operator account of the tablet scene is active" \
  "$(sql "select count(*) from users where email like 'operator1@%' and \"isActive\"")" "1"
is "order WO-12579-002 has an open material shortage (readiness gate)" \
  "$(sql "select case when count(*) > 0 then 'open' else 'none' end from shortage_items s join production_orders o on o.id = s.\"productionOrderId\" where o.\"orderNo\"='WO-12579-002' and s.status::text not in ('RESOLVED','CLOSED','CANCELLED')")" "open"
is "job 12571 is open (job journey)" \
  "$(sql "select case when count(*) > 0 then 'open' else 'none' end from production_orders where \"jobNo\"='12571' and status not in ('CLOSED','COMPLETED','CANCELLED')")" "open"
is "factory acceptance FAT-0066 is in progress" "$(sql "select status from fat_events where \"fatNo\"='FAT-0066'")" "IN_PROGRESS"
is "engineering change ECN-0031 is approved" "$(sql "select status from ecns where \"ecnNo\"='ECN-0031'")" "APPROVED"
is "panel 26-04717 is shipped (genealogy and data book)" "$(sql "select status from panel_units where \"serialNo\"='26-04717'")" "SHIPPED"

down="$(sql "select to_char((d.\"startAt\" at time zone 'UTC') at time zone '$PLANT_TZ', 'YYYY-MM-DD HH24:MI') from machine_downtimes d join machines m on m.id = d.\"machineId\" where m.code='CU-BND-01' and d.\"endAt\" is null order by d.\"startAt\" desc limit 1")"
if [ -z "$down" ]; then bad "the bending machine CU-BND-01 has no open breakdown"
elif [ "$down" = "$(TZ=$PLANT_TZ date +%F) 08:35" ]; then ok "the bending machine CU-BND-01 has been down since 08:35 today"
else note "the bending machine CU-BND-01 is down since $down, not 08:35 today: say that hour in the demo"; fi

# ── 4. the scenes added for the second demonstration ────────────────────────────────────
# Work cycle, scheduling, auto-schedule, quality analysis, reports, video and the AI centre
# read live data and change nothing; these are the few records they name.
echo
echo "Records of the scenes added for the second demonstration"
is "two nonconformances wait for a decision: the paint scratch on a unit and the surge arresters at receiving" \
  "$(sql "select count(*) filter (where title like '%paint scratched%') || ' ' || count(*) filter (where title like 'Surge arresters SA-12%') from ncrs where status='OPEN'")" "1 1"
is "the corrective action on the torque wrench is in work (CAPA)" \
  "$(sql "select coalesce(max(status::text), 'none') from capas where title like 'Repeated torque failures%'")" "ACTION"
is "a camera inspection waits for a person's review and carries its clip (AI vision)" \
  "$(sql "select case when count(*) > 0 then 'yes' else 'none' end from vision_inspections v where v.verdict::text='REVIEW' and exists (select 1 from attachments a where a.\"entityType\"='VisionInspection' and a.\"entityId\"=v.id and a.kind::text='VIDEO')")" "yes"
is "the safety alerts carry their camera clip (video export)" \
  "$(sql "select case when count(*) > 0 then 'yes' else 'none' end from attachments where \"entityType\"='SafetyAlert' and kind::text='VIDEO'")" "yes"
is "the cost rates of poor quality are set (quality analysis)" \
  "$(sql "select case when count(*) > 0 then 'set' else 'none' end from factories where settings->'quality'->'cost' is not null")" "set"
is "order WO-26-0193 has its FAT booked after its planned end (the AI centre names it)" \
  "$(sql "select case when count(*) > 0 then 'after' else 'not after' end from fat_events f join production_orders o on o.id = f.\"productionOrderId\" where o.\"orderNo\"='WO-26-0193' and f.\"scheduledAt\" > o.\"plannedEnd\"")" "after"
ranked="$(sql "select count(*) from production_orders where \"planRank\" is not null")"
case "$ranked" in
  0) ok "the plan loads by the standard rule: no sequence is approved yet (auto-schedule scene not played)" ;;
  ''|*[!0-9]*) bad "the loading sequence could not be read: $ranked" ;;
  *) bad "an auto-schedule sequence is approved ($ranked orders ranked): press \"Back to the standard rule\" in the auto-schedule window as the planner; no data reload is needed" ;;
esac

# ── 5. the AI chat assistant ────────────────────────────────────────────────────────────
# Reads only: the key is tested for presence inside the API container and never printed,
# and the model is never asked anything from here.
echo
echo "AI chat assistant"
keyed=unknown
if [ -z "${DEMO_CHECK_PSQL:-}" ]; then
  if docker exec "$API_CONTAINER" sh -c 'test -n "${ASSISTANT_API_KEY:-}"' 2>/dev/null; then keyed=yes; else keyed=no; fi
elif [ -n "${ASSISTANT_API_KEY:-}" ]; then keyed=yes; else keyed=no; fi
asked="$(sql "select count(*) filter (where status='DONE') || ' ' || count(*) from assistant_turns")"
case "$asked" in
  [0-9]*' '[0-9]*) done_n="${asked%% *}"; all_n="${asked##* }" ;;
  *) done_n=''; all_n='' ;;
esac
if [ -z "$all_n" ]; then
  note "the assistant's tables are not in this database yet: update the server first (git pull, build, up), then run this check again"
elif [ "$keyed" = no ]; then
  note "the AI chat assistant is not connected: no ASSISTANT_API_KEY on this server. Its page says so and the other scenes do not need it (docs/deploy/HOSTINGER.md, \"AI chat assistant\")"
else
  ok "the server holds a key for the AI chat assistant (not shown)"
  off="$(sql "select count(*) from factories where settings->'modules'->>'assistant' = 'false'")"
  case "$off" in
    0) ok "the plant keeps the assistant switched on (Administration, Modules)" ;;
    ''|*[!0-9]*) note "the plant's switch of the assistant could not be read: $off" ;;
    *) note "the assistant is switched off for $off plant(s): switch it on in Administration, Modules, as the administrator" ;;
  esac
  if [ "${done_n:-0}" -gt 0 ] 2>/dev/null; then ok "the assistant has answered here: $done_n of $all_n question(s) reached their answer"
  elif [ "${all_n:-0}" -gt 0 ] 2>/dev/null; then note "no question reached its answer yet ($all_n asked): open the assistant, ask one, and read the message it shows; the reason is in: docker logs $API_CONTAINER 2>&1 | grep 'Assistant:'"
  else note "the key was never tried on this server: open the assistant as plant.manager and ask one suggested question before the demo"
  fi
fi

echo
if [ "$fail" -eq 0 ]; then
  printf '\033[32mREADY\033[0m: %s passed, %s to note. No data reload is needed.\n' "$pass" "$warn"
else
  printf '\033[31mNOT READY\033[0m: %s failed, %s passed, %s to note.\n' "$fail" "$pass" "$warn"
  echo "Read the FAIL lines before reloading anything: a wrong time zone is fixed in the compose"
  echo "file and a stopped container by starting it, not by a reload. Only records in the wrong"
  echo "state (a scene already played, data never loaded) call for loading the demo data again."
fi
echo
[ "$fail" -eq 0 ]
