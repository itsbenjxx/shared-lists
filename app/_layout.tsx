import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { Screen, Txt } from '../src/components/ui';
import { bootstrap } from '../src/core/bootstrap';
import { useTheme } from '../src/core/theme';
import { provideSessionStore, useSession } from '../src/store/useSession';

export default function RootLayout() {
  const boot = bootstrap();
  if (!boot.ok) {
    return (
      <Screen>
        <Txt style={{ fontWeight: '700', marginTop: 48 }}>Configuration manquante</Txt>
        <Txt muted>
          Copiez .env.example vers .env et renseignez EXPO_PUBLIC_SUPABASE_URL et
          EXPO_PUBLIC_SUPABASE_ANON_KEY, puis relancez Expo.
        </Txt>
        <Txt muted>{boot.error}</Txt>
      </Screen>
    );
  }
  provideSessionStore(boot.sessionStore);
  return <AuthGate setAppActive={boot.setAppActive} />;
}

function AuthGate({ setAppActive }: { setAppActive: (active: boolean) => void }) {
  const theme = useTheme();
  const status = useSession((s) => s.status);
  const init = useSession((s) => s.init);
  const runtime = useSession((s) => s.runtime);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (state === 'active') runtime?.requestSync();
    });
    return () => sub.remove();
  }, [setAppActive, runtime]);

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: theme.bg }}>
        <ActivityIndicator color={theme.primary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === 'signedIn'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
