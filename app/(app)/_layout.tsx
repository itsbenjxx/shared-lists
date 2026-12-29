import { Stack } from 'expo-router';
import { useTheme } from '../../src/core/theme';

export default function AppLayout() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.bg },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Mes listes' }} />
      <Stack.Screen name="list/[id]/index" options={{ title: 'Liste' }} />
      <Stack.Screen name="list/[id]/members" options={{ title: 'Membres' }} />
    </Stack>
  );
}
