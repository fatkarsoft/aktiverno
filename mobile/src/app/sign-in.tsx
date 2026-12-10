import { Redirect } from 'expo-router';
import { Button, Input, Label, Text, TextField } from 'heroui-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Screen } from '@/components/screen';
import { errorMessage, messages } from '@/i18n';
import { authClient } from '@/lib/auth-client';
import { useSession } from '@/lib/session';

/** Email + password sign-in, the same accounts as the web (no sign-up: accounts are opened by Aktiverno, ADR-0012). */
export default function SignIn() {
  const { signedIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (signedIn) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) {
        if (__DEV__) console.warn(`[auth] sign-in → ${result.error.status} ${result.error.code ?? ''}`);
        setError(errorMessage(result.error.code));
      }
    } catch {
      setError(errorMessage('NETWORK'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-center">
        <View className="gap-8">
          <View className="gap-2">
            <Text type="h3">{messages.signIn.title}</Text>
            <Text className="text-muted">{messages.signIn.subtitle}</Text>
          </View>
          <View className="gap-4">
            <TextField isRequired>
              <Label>{messages.signIn.email}</Label>
              <Input
                testID="sign-in-email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="username"
              />
            </TextField>
            <TextField isRequired isInvalid={!!error}>
              <Label>{messages.signIn.password}</Label>
              <Input
                testID="sign-in-password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                onSubmitEditing={() => void submit()}
              />
            </TextField>
            {error ? (
              <Text testID="sign-in-error" className="text-danger">
                {error}
              </Text>
            ) : null}
          </View>
          <Button testID="sign-in-submit" onPress={() => void submit()} isDisabled={busy || !email || !password}>
            {messages.signIn.submit}
          </Button>
          <Text className="text-center text-muted">{messages.signIn.noAccount}</Text>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
