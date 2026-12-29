import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { AddBar, Button, Screen, SyncBadge, Txt } from '../../../../src/components/ui';
import { useTheme } from '../../../../src/core/theme';
import { useDataStore } from '../../../../src/store/data';
import { useLiveQuery } from '../../../../src/store/useLiveQuery';
import { useRuntime } from '../../../../src/store/useSession';

export default function ListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const runtime = useRuntime();
  const syncStatus = useDataStore((s) => s.syncStatus);
  const list = useLiveQuery(
    async () =>
      runtime
        ? (await runtime.lists.listForUser(runtime.userId)).find((l) => l.id === id)
        : undefined,
    [runtime, id],
    undefined,
  );
  const items = useLiveQuery(
    async () => (runtime ? runtime.items.listItems(id) : []),
    [runtime, id],
    [],
  );
  if (!runtime) return null;

  const canWrite = list !== undefined && list.role !== 'viewer';
  const changed = () => runtime.onLocalChange();

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: list?.name ?? 'Liste',
          headerRight: () => (
            <Button
              variant="secondary"
              label="Membres"
              onPress={() => router.push(`/list/${id}/members`)}
            />
          ),
        }}
      />
      <SyncBadge status={syncStatus} />
      {canWrite ? (
        <AddBar
          placeholder="Ajouter un article"
          onSubmit={async (name) => {
            await runtime.items.addItem(id, runtime.userId, name);
            changed();
          }}
        />
      ) : (
        <Txt muted>Lecture seule</Txt>
      )}
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ gap: 6 }}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={() => runtime.requestSync()} />
        }
        ListEmptyComponent={<Txt muted>Aucun article.</Txt>}
        renderItem={({ item }) => (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: t.surface,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.checked, disabled: !canWrite }}
              disabled={!canWrite}
              onPress={async () => {
                await runtime.items.setChecked(item.id, !item.checked);
                changed();
              }}
              style={{ flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center' }}
            >
              <Txt>{item.checked ? '☑' : '☐'}</Txt>
              <Txt
                muted={item.checked}
                style={{ flex: 1, textDecorationLine: item.checked ? 'line-through' : 'none' }}
              >
                {item.name}
              </Txt>
            </Pressable>
            {canWrite ? (
              <Button
                variant="danger"
                label="Retirer"
                onPress={async () => {
                  await runtime.items.softDelete(item.id);
                  changed();
                }}
              />
            ) : null}
          </View>
        )}
      />
    </Screen>
  );
}
