#!/bin/bash
# Temporary proof only (never merge): walk what PR 295 changed, on a release APK built from main.
# 1. the Write a letter tab after a kit opened from Home and from a link; 2. Back while typing keeps the words.
# The header's "← Back" is tapped where a finger taps it (top left), because the keyboard has its own "Back".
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
headerback() { # one finger tap on the header's "← Back", with whatever is open (keyboard or not)
  adb exec-out screencap -p > "$OUT/$1-before-tap.png"
  adb shell input tap 125 205
  sleep 5
}
fresh() { # a clean install's state, the app open on Home
  adb shell pm clear "$PKG" >/dev/null
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
  sleep 30; run start "$1"
}

sleep 60
calm
fresh c0-home
run kit-home c1-kit-from-home
headerback c2
run on-home c2-back-is-home
fresh d0-home
run type-name d1-typing-name
headerback d2
run on-home d2-one-tap-back-while-typing
run reopen-name d3-name-kept
run type-dob d4-typing-date
headerback d5
run next-dob d5-date-kept-after-header-back
run type-ssn d6-typing-digits
run android-back-ssn d7-digits-kept-after-android-back

cat "$OUT/reach.txt"
adb logcat -d -t 600 > "$OUT/logcat.txt"
grep -q "^FAIL" "$OUT/reach.txt" && exit 1
exit 0
