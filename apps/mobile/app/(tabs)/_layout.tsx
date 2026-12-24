import { useRef } from 'react';
import { Text } from 'react-native';
import { Tabs } from 'expo-router/tabs';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { color, font } from '../../src/theme';
import { TABS, shownTab, type Tab } from '../../src/screens';
import { flushFields } from '../../src/ui';
// Three tabs, words only, always visible (make-it-calm section 7). Android back from another
// tab's root returns to Write a letter. A screen opened from Home keeps Home lit (src/screens.ts,
// shownTab); tapping a tab always shows that tab's own first page.
export default function TabsLayout() {
  const pathname = usePathname();
  const { from } = useGlobalSearchParams<{ from?: string }>();
  const origin = useRef<Tab | null>(null);
  const shown = shownTab(pathname, from, origin.current);
  origin.current = shown.origin;
  return (
    <Tabs backBehavior="firstRoute" screenOptions={{ headerShown: false, tabBarActiveTintColor: color.carbon, tabBarInactiveTintColor: color.carbonMuted,
      tabBarStyle: { backgroundColor: color.paperRaised, borderTopColor: color.rule },
      tabBarLabelStyle: { fontFamily: font.bodyBold, fontSize: 14 }, tabBarIconStyle: { display: 'none' },
      // Each tab is as wide as its words (plus an equal share of what is left), so all four fit a 320 pt screen.
      tabBarItemStyle: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' } }}>
      {TABS.map(t => <Tabs.Screen key={t.tab} name={t.tab} options={{ title: t.label,
        // Like iOS's own tab bars the words do not grow with the text size: a long press shows the tab's title large
        // (the tab bar library sets that up from `title`).
        tabBarLabel: () => <Text allowFontScaling={false} style={{ fontFamily: font.bodyBold, fontSize: 14, color: shown.tab === t.tab ? color.carbon : color.carbonMuted }}>{t.label}</Text>,
        tabBarAccessibilityLabel: shown.tab === t.tab ? `${t.label}, current tab` : t.label }}
        listeners={({ navigation, route }) => ({ tabPress: () => {
          origin.current = null;
          // A stack left on a screen opened from another tab opens on its own first page.
          const state = (route as { state?: { key: string; index?: number; routes: { name: string }[] } }).state;
          if (!state) return;
          // These take screens away, maybe one with a half-typed box: end typing first, so its last letters are saved.
          const after = (action: Parameters<typeof navigation.dispatch>[0]) => { void flushFields().then(() => navigation.dispatch(action)); };
          // A link or another tab can leave one screen alone in a stack with no first page under it, and then a tap on
          // this tab had nothing to go to: put the first page there.
          if (state.routes[0]?.name !== 'index') after({ type: 'RESET', payload: { ...state, index: 0, routes: [{ name: 'index' }] }, target: state.key });
          else if ((state.index ?? 0) > 0 && !navigation.isFocused()) after({ type: 'POP_TO_TOP', target: state.key });
        } })} />)}
    </Tabs>
  );
}
