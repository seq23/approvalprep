#!/bin/bash
# Temporary proof only (never merge): tap Buy on the three buy screens of a PREVIEW build (pretend purchases,
# nothing charged, never uploaded) and read the phone's own sale record around each tap. No app code changed:
# the record is watched by triggers added to the phone's database from outside the app.
set -u
APK="$1"; OUT="$2"; PKG="com.approvalprep.app"
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="/data/data/$PKG/files/SQLite"; DB="$DIR/approvalprep-kit.db"
UNKNOWN="We could not confirm whether you were charged. Do not buy it again yet. Check your store purchase history, then tap Restore purchase."
mkdir -p "$OUT/maestro"
: > "$OUT/reach.txt"
adb install -r "$APK" || exit 1
adb root; adb wait-for-device; sleep 8
adb shell which sqlite3 || { echo "FAIL no sqlite3 on this emulator" | tee -a "$OUT/reach.txt"; exit 1; }
adb shell settings put global hide_error_dialogs 1

failed=0
say() { echo "$*" | tee -a "$OUT/reach.txt"; }
bad() { say "FAIL $*"; failed=1; adb exec-out screencap -p > "$OUT/fail-$(echo "$*" | tr -c 'a-zA-Z0-9' '-' | cut -c1-60).png"; }
calm() {
  if adb shell dumpsys window | grep -q "Application Not Responding: com.google.android.apps.nexuslauncher"; then
    adb shell am force-stop com.google.android.apps.nexuslauncher; say "cleared the launcher dialog"; sleep 5
  fi
}
sql() { adb shell sqlite3 "$DB" | tr -d '\r'; } # SQL on stdin
own() { adb shell "chown -R \$(stat -c %u:%g /data/data/$PKG) $DIR && restorecon -R $DIR"; }
flow() { # flow <file> <tag> [maestro -e args]
  local file="$1" tag="$2"; shift 2; calm
  if maestro test "$@" "$HERE/buy/$file.yaml" > "$OUT/maestro/$tag.log" 2>&1; then say "ok $tag"; sleep 2; adb exec-out screencap -p > "$OUT/$tag.png"
  else bad "$tag"; tail -15 "$OUT/maestro/$tag.log"; fi
}
stop() { adb shell am force-stop "$PKG"; sleep 2; }
link() { adb shell "am start -W -a android.intent.action.VIEW -d 'approvalprep:///$1' $PKG" > /dev/null; sleep 8; }
is() { # is <what> <expected> <got>
  if [ "$2" = "$3" ]; then say "ok $1"; else bad "$1"; say "  expected: $2"; say "  got: $3"; fi
}
record() { echo "SELECT product || '|' || line FROM open_sales;" | sql; }
log() { echo "SELECT op || '|' || product || COALESCE('|' || line, '') FROM sale_log ORDER BY n;" | sql; }

screen() { # screen <name> <path> <product id> <buy button regex> <message>
  local name="$1" path="$2" product="$3" button="$4" message="$5"
  say "== $name"
  adb shell pm clear "$PKG" > /dev/null
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > /dev/null
  sleep 30; flow start "$name-0-home"
  link "$path"; flow ready "$name-1-before" -e BUTTON="$button"
  stop
  sql <<'SQL'
CREATE TABLE sale_log (n INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL, product TEXT NOT NULL, line TEXT);
CREATE TRIGGER log_write AFTER INSERT ON open_sales BEGIN INSERT INTO sale_log (op, product, line) VALUES ('written', NEW.product, NEW.line); END;
CREATE TRIGGER log_clear AFTER DELETE ON open_sales BEGIN INSERT INTO sale_log (op, product) VALUES ('cleared', OLD.product); END;
SQL
  own
  is "$name: no sale record before the tap" "" "$(record)"

  # Part 1: a normal tap. The record is written before the pretend charge and cleared after it.
  link "$path"; flow buy "$name-2-bought" -e BUTTON="$button" -e MESSAGE="$message"
  stop
  log > "$OUT/$name-log-buy.txt"; cat "$OUT/$name-log-buy.txt" | tee -a "$OUT/reach.txt"
  is "$name: written then cleared" "$(printf 'written|%s|%s\ncleared|%s' "$product" "$UNKNOWN" "$product")" "$(cat "$OUT/$name-log-buy.txt")"
  is "$name: nothing left after the sale" "" "$(record)"

  # Part 2: close and reopen. A test trigger refuses the app's clearing write, as if the app died before it.
  sql <<'SQL'
DELETE FROM sale_log;
CREATE TRIGGER block_clear BEFORE DELETE ON open_sales BEGIN INSERT INTO sale_log (op, product) VALUES ('clear-blocked', OLD.product); SELECT RAISE(IGNORE); END;
SQL
  own
  link "$path"; flow buy "$name-3-bought-again" -e BUTTON="$button" -e MESSAGE="$message"
  stop
  is "$name: the app's own record is still on the phone after closing" "$product|$UNKNOWN" "$(record)"
  echo "DROP TRIGGER block_clear;" | sql; own
  link "$path"; flow held "$name-4-reopened-held" -e BUTTON="$button" -e MESSAGE="$UNKNOWN"
  flow release "$name-5-released" -e BUTTON="$button"
  stop
  log > "$OUT/$name-log-reopen.txt"; cat "$OUT/$name-log-reopen.txt" | tee -a "$OUT/reach.txt"
  is "$name: record cleared after 'I was not charged'" "" "$(record)"
}

sleep 60
calm
screen credit-kit "letters/unlock?kit=credit-letter-kit" ap_credit_kit "Get this kit, .* once" "Preview: this kit is open for this visit. Nothing was charged."
screen bundle "letters/bundle" ap_complete_bundle "Get the bundle, .* once" "Preview: every kit is open for this visit. Nothing was charged."
screen rental-files "letters/files?kit=rental-application-kit" ap_rental_application_kit "Get this kit, .* once" "Preview: this kit is open for this visit. Nothing was charged."

adb logcat -d -t 800 > "$OUT/logcat.txt"
say "result: $([ $failed = 0 ] && echo ALL OK || echo SOMETHING FAILED)"
exit $failed
