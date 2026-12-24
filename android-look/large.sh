#!/bin/bash
# Temporary proof only: walk the release APK at the largest Android text and take pictures.
set -u
APK="$1"; OUT="$2"; PKG="com.approvalprep.app"; SCHEME="approvalprep"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/tmp" "$OUT/maestro"
adb install -r "$APK" || exit 1
adb shell settings put global hide_error_dialogs 1
adb shell settings put system font_scale 2.0
echo "font_scale: $(adb shell settings get system font_scale)" | tee "$OUT/reach.txt"

calm() { # the launcher's "isn't responding" dialog is the emulator's, not the app's
  if adb shell dumpsys window | grep -q "Application Not Responding: com.google.android.apps.nexuslauncher"; then
    adb shell am force-stop com.google.android.apps.nexuslauncher; echo "cleared the launcher dialog" >> "$OUT/reach.txt"; sleep 5
  fi
}
top() { for _ in 1 2 3 4 5 6; do adb shell input swipe 540 800 540 1900 120; done; sleep 2; }
page() { # picture one screen from its top until it stops moving
  local name="$1" i=1 prev=""
  top
  while [ $i -le 9 ]; do
    calm
    adb exec-out screencap -p > "$OUT/tmp/now.png"
    if [ -n "$prev" ] && cmp -s "$prev" "$OUT/tmp/now.png"; then break; fi
    cp "$OUT/tmp/now.png" "$OUT/$name-$i.png"; prev="$OUT/$name-$i.png"
    adb shell input swipe 540 1600 540 850 700; sleep 3; i=$((i+1))
  done
  adb shell pidof "$PKG" >/dev/null || echo "APP NOT RUNNING after $name" >> "$OUT/reach.txt"
  top
}
reach() { # run one tap flow; a screen that cannot be reached is written down, never skipped quietly
  local name="$1"
  calm
  if maestro test "$HERE/walk/$name.yaml" > "$OUT/maestro/$name.log" 2>&1; then echo "reached $name" >> "$OUT/reach.txt"
  else echo "REACH FAIL $name" >> "$OUT/reach.txt"; adb exec-out screencap -p > "$OUT/fail-$name.png"; fi
}
link() { # open one screen by its address
  adb shell "am start -W -a android.intent.action.VIEW -d '$SCHEME:///$2' $PKG" >/dev/null 2>&1 || echo "REACH FAIL $1" >> "$OUT/reach.txt"
  sleep 8
  page "$1"
}

sleep 60
calm
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 45
page 01-home
link 02-question1 'letters/bureau-dispute?from=/'
reach q2
page 03-question2
reach q3
page 03-question3
reach q4
page 03-question4
reach q5
page 03-question5
reach q6
page 03-question6
reach q7
page 03-question7
reach draft
page 04-result
link 05-write letters
link 06-studio letters/studio
link 07-mine mine
link 08-settings more
link 09-paywall-bundle letters/bundle
link 10-paywall-credit 'letters/unlock?kit=credit-letter-kit'
link 11-paywall-explanation 'letters/unlock?kit=letter-of-explanation-kit'
link 12-paywall-files 'letters/files?kit=rental-application-kit'

cat "$OUT/reach.txt"
if grep -q "REACH FAIL\|APP NOT RUNNING" "$OUT/reach.txt"; then adb logcat -d -t 400 > "$OUT/logcat.txt"; exit 1; fi
