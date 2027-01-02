import { StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button } from './ui';
import { color, space, type } from './theme';

/** Shown when a screen throws, instead of a blank or closed app. It sends nothing anywhere and shows no
 *  error text, which could carry a name or an account number. */
export function ErrorScreen({ retry }: { retry: () => void }) {
  return <SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: color.paper }}>
      <StatusBar barStyle="dark-content" />
      <View style={{ flex: 1, justifyContent: 'center', padding: space[5], gap: space[4] }}>
        <Text accessibilityRole="header" style={type.section}>Something went wrong</Text>
        <Text style={type.body}>The letters saved on this device are still here.</Text>
        <Button primary label="Try again" onPress={retry} />
      </View>
    </SafeAreaView>
  </SafeAreaProvider>;
}
