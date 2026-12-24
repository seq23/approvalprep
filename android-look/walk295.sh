#!/bin/bash
# Temporary proof only (never merge): walk what PR 295 changed, on a release APK built from main.
# 1. the Write a letter tab after a kit opened from Home and from a link; 2. Back while typing keeps the words;
# 3. the largest text walk (large.sh). Every step that cannot be done is written down and fails the run.
set -u
APK="$1"; OUT="$2"; PKG="com.approvalprep.app"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/maestro"
adb install -r "$APK" || exit 1
adb shell settings put global hide_error_dialogs 1
adb shell settings put system font_scale 1.0
echo "font_scale: $(adb shell settings get system font_scale)" | tee "$OUT/reach.txt"

calm() {
  if adb shell dumpsys window | grep -q "Application Not Responding: com.google.android.apps.nexuslauncher"; then
    adb shell am force-stop com.google.android.apps.nexuslauncher; echo "cleared the launcher dialog" >> "$OUT/reach.txt"; sleep 5
  fi
}
shot() { sleep 3; calm; adb exec-out screencap -p > "$OUT/$1.png"; }
run() {
  calm
  if maestro test "$HERE/walk295/$1.yaml" > "$OUT/maestro/$2.log" 2>&1; then echo "ok $2" >> "$OUT/reach.txt"; shot "$2"
  else echo "FAIL $2" >> "$OUT/reach.txt"; adb exec-out screencap -p > "$OUT/fail-$2.png"; fi
}
fresh() { # a clean install's state, the app open on Home
  adb shell pm clear "$PKG" >/dev/null
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 30; run start "$1"
}
linkkit() {
  adb shell "am start -W -a android.intent.action.VIEW -d 'approvalprep:///letters/unlock?kit=credit-letter-kit' $PKG" >/dev/null 2>&1 || echo "FAIL $1 (link)" >> "$OUT/reach.txt"
  sleep 10; run kit-shown "$1"
}

sleep 60
calm
# 1. The tab after a kit from Home, then after a kit from a link.
fresh a0-home
run kit-home a1-kit-from-home
run tab-write a2-tab-after-home
fresh b0-home
linkkit b1-kit-from-link
run tab-write b2-tab-after-link
# Back from each kit goes where the person came from.
fresh c0-home
run kit-home c1-kit-from-home
run back-to-home c2-back-is-home
linkkit c3-kit-from-link
run back-to-list c4-back-is-list
# 2. Back while typing keeps the words.
fresh d0-home
run type-name d1-typing-name
run back-to-home d2-header-back-while-typing
run reopen-name d3-name-kept
run type-dob d4-typing-date
run back-then-next-dob d5-date-kept-after-header-back
run type-ssn d6-typing-digits
run android-back-ssn d7-digits-kept-after-android-back

first=0
grep -q "^FAIL" "$OUT/reach.txt" && first=1
cat "$OUT/reach.txt"
adb logcat -d -t 600 > "$OUT/logcat.txt"
# 3. Largest text.
adb shell pm clear "$PKG" >/dev/null
bash "$HERE/large.sh" "$APK" "$OUT/large"; second=$?
exit $(( first + second ))
