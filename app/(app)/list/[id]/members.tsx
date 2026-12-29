import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Button, Field, Screen, Txt } from '../../../../src/components/ui';
import { useTheme } from '../../../../src/core/theme';
import { emailSchema } from '../../../../src/core/validation';
import { messageFor } from '../../../../src/store/session';
import { useLiveQuery } from '../../../../src/store/useLiveQuery';
import { useRuntime } from '../../../../src/store/useSession';

const ROLE_LABEL = { owner: 'Propriétaire', editor: 'Éditeur', viewer: 'Lecteur' } as const;

export default function Members() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const runtime = useRuntime();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);

  const members = useLiveQuery(
    async () => (runtime ? runtime.members.listMembers(id) : []),
    [runtime, id],
    [],
  );
  const myRole = useLiveQuery(
    async () =>
      runtime
        ? (await runtime.lists.listForUser(runtime.userId)).find((l) => l.id === id)?.role
        : undefined,
    [runtime, id],
    undefined,
  );
  if (!runtime) return null;
  const isOwner = myRole === 'owner';

  const invite = async () => {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) return setFeedback({ text: 'Adresse email invalide.', error: true });
    setBusy(true);
    try {
      await runtime.invite.inviteMember(id, parsed.data, role);
      setEmail('');
      setFeedback({ text: 'Invitation envoyée.', error: false });
      runtime.requestSync();
    } catch (e) {
      setFeedback({ text: messageFor(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      {isOwner ? (
        <View style={{ gap: 8 }}>
          <Txt style={{ fontWeight: '600' }}>Inviter quelqu&apos;un (déjà inscrit)</Txt>
          <Field
            placeholder="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              variant={role === 'editor' ? 'primary' : 'secondary'}
              label="Éditeur"
              onPress={() => setRole('editor')}
            />
            <Button
              variant={role === 'viewer' ? 'primary' : 'secondary'}
              label="Lecteur"
              onPress={() => setRole('viewer')}
            />
            <Button label="Inviter" onPress={invite} busy={busy} />
          </View>
          {feedback ? (
            <Txt danger={feedback.error} accessibilityRole="alert">
              {feedback.text}
            </Txt>
          ) : null}
        </View>
      ) : null}
      <FlatList
        data={members}
        keyExtractor={(m) => m.userId}
        contentContainerStyle={{ gap: 6 }}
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
            <View style={{ flex: 1 }}>
              <Txt>{item.email || item.userId}</Txt>
              <Txt muted style={{ fontSize: 12 }}>
                {ROLE_LABEL[item.role]}
              </Txt>
            </View>
            {isOwner && item.role !== 'owner' ? (
              <Button
                variant="danger"
                label="Retirer"
                onPress={async () => {
                  await runtime.members.removeMember(id, item.userId);
                  runtime.onLocalChange();
                }}
              />
            ) : null}
          </View>
        )}
      />
    </Screen>
  );
}
