import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Button, Field, Screen, Txt } from '../../src/components/ui';
import { useSession } from '../../src/store/useSession';

export default function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // One selector per field: zustand 5 loops if a selector returns a fresh object each render.
  const signIn = useSession((s) => s.signIn);
  const signUp = useSession((s) => s.signUp);
  const error = useSession((s) => s.error);
  const notice = useSession((s) => s.notice);

  const submit = async () => {
    setBusy(true);
    try {
      await (mode === 'in' ? signIn(email, password) : signUp(email, password));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ gap: 12, paddingTop: 72 }}
          keyboardShouldPersistTaps="handled"
        >
          <Txt style={{ fontSize: 28, fontWeight: '700' }}>SharedLists</Txt>
          <Txt muted>
            {mode === 'in' ? 'Connectez-vous pour retrouver vos listes.' : 'Créez votre compte.'}
          </Txt>
          <Field
            placeholder="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            value={email}
            onChangeText={setEmail}
          />
          <Field
            placeholder="Mot de passe"
            secureTextEntry
            autoCapitalize="none"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            textContentType={mode === 'in' ? 'password' : 'newPassword'}
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
          />
          {error ? (
            <Txt danger accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          {notice ? <Txt accessibilityRole="alert">{notice}</Txt> : null}
          <Button
            label={mode === 'in' ? 'Se connecter' : "S'inscrire"}
            onPress={submit}
            busy={busy}
          />
          <Button
            variant="secondary"
            label={mode === 'in' ? 'Créer un compte' : "J'ai déjà un compte"}
            onPress={() => setMode(mode === 'in' ? 'up' : 'in')}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
