import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTheme } from '../../src/core/theme';
import { useSession } from '../../src/store/useSession';

/** Target of the email confirmation link: exchanges its one-time code, then leaves for `/`. */
export default function AuthCallback() {
  const theme = useTheme();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const confirmEmail = useSession((s) => s.confirmEmail);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (code) await confirmEmail(code);
      if (!cancelled) setDone(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [code, confirmEmail]);

  if (done) return <Redirect href="/" />;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: theme.bg }}>
      <ActivityIndicator color={theme.primary} />
    </View>
  );
}
