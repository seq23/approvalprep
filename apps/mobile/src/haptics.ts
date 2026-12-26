import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { feel } from './feel';

/** Touch answers for main buttons only: tap on press, success or error when the work ends. */
export const haptics = feel({
  android: kind => Haptics.performAndroidHapticsAsync(
    kind === 'tap' ? Haptics.AndroidHaptics.Virtual_Key : kind === 'success' ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Reject),
  impact: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  notify: kind => Haptics.notificationAsync(kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error),
}, Platform.OS);
