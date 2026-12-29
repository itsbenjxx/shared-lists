import { router, Stack } from 'expo-router';
import { Alert, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { AddBar, Button, Screen, SyncBadge, Txt } from '../../src/components/ui';
import { useTheme } from '../../src/core/theme';
import { useDataStore } from '../../src/store/data';
import { useLiveQuery } from '../../src/store/useLiveQuery';
import { useRuntime, useSession } from '../../src/store/useSession';

const ROLE_LABEL = { owner: 'Propriétaire', editor: 'Éditeur', viewer: 'Lecteur' } as const;

export default function Lists() {
  const t = useTheme();
  const runtime = useRuntime();
  const signOut = useSession((s) => s.signOut);
  const syncStatus = useDataStore((s) => s.syncStatus);
  const lists = useLiveQuery(
    async () => (runtime ? runtime.lists.listForUser(runtime.userId) : []),
    [runtime],
    [],
  );
  if (!runtime) return null;

  const confirmDelete = (id: string, name: string) =>
    Alert.alert('Supprimer la liste', `Supprimer « ${name} » pour tous ses membres ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: async () => {
          await runtime.lists.softDelete(id);
          runtime.onLocalChange();
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => <Button variant="secondary" label="Déconnexion" onPress={signOut} />,
        }}
      />
      <SyncBadge status={syncStatus} />
      <AddBar
        placeholder="Nouvelle liste"
        onSubmit={async (name) => {
          await runtime.lists.createList(runtime.userId, name);
          runtime.onLocalChange();
        }}
      />
      <FlatList
        data={lists}
        keyExtractor={(l) => l.id}
        contentContainerStyle={{ gap: 8 }}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={() => runtime.requestSync()} />
        }
        ListEmptyComponent={<Txt muted>Aucune liste. Créez-en une ci-dessus.</Txt>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/list/${item.id}`)}
            style={{
              backgroundColor: t.surface,
              borderRadius: 12,
              padding: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '600' }}>{item.name}</Txt>
              <Txt muted style={{ fontSize: 12 }}>
                {ROLE_LABEL[item.role]}
              </Txt>
            </View>
            {item.role === 'owner' ? (
              <Button
                variant="danger"
                label="Supprimer"
                onPress={() => confirmDelete(item.id, item.name)}
              />
            ) : null}
          </Pressable>
        )}
      />
    </Screen>
  );
}
