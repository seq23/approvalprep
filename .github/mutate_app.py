#!/usr/bin/env python3
"""Undo one fix in apps/mobile (run from that folder), so its test can be seen to go red."""
import pathlib
import re
import sys

SCREENS = ['app/(tabs)/letters/unlock.tsx', 'app/(tabs)/letters/files.tsx', 'app/(tabs)/letters/bundle.tsx']


def cut(paths, pattern, replacement=''):
    for path in paths:
        file = pathlib.Path(path)
        text, count = re.subn(pattern, replacement, file.read_text(), count=1, flags=re.M)
        if count != 1:
            sys.exit(f'mutation did not apply to {path}: {pattern}')
        file.write_text(text)


MUTANTS = {
    'none': lambda: None,
    'presale': lambda: cut(SCREENS, r'await noteSale\([A-Za-z_.]+, UNKNOWN_LINE\); '),
    'focushold': lambda: cut(SCREENS, r'^\s*else if \(held && active\) \{.*\n'),
    'settle': lambda: cut(SCREENS, r"^\s*if \(action === 'buy'\) await settle\(.*\n"),
    'escape': lambda: cut(SCREENS, r"^\s*\{standing === 'hold' && message !== KEPT_PAID_LINE .*\n"),
    'clearowned': lambda: cut(SCREENS, r'await settle\(null\);(?=\n\s*else if \(held)', 'void 0;'),
    'statusbar': lambda: cut(['app/_layout.tsx'], r'^\s*<StatusBar barStyle="dark-content" />\n'),
    'backflush': lambda: cut(['src/nav.tsx'], r'if \(!typing\(\)\) return move\(route, from\);', 'return move(route, from);'),
    'swipe': lambda: cut(['src/nav.tsx'], r'^\s*usePreventRemove\(.*\n'),
    'skipread': lambda: cut(['app/(tabs)/letters/studio.tsx'], r"^\s*\{!editing && enoughToRead .*\n"),
    'order': lambda: cut(['../../src/lib/letterStudioCore.mjs'], r"\[F\.name, F\.happened, F\.recipient,", '[F.name, F.recipient, F.happened,'),
    'focusnotify': lambda: cut(['src/ui.tsx'], r'focused\.current = true; typingChanged\(\);', 'focused.current = true;'),
}

MUTANTS[sys.argv[1]]()
print('applied', sys.argv[1])
