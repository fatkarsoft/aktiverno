import { Redirect } from 'expo-router';
import { Button, Input, Label, Text, TextField } from 'heroui-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Image, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Text as NativeText, View } from 'react-native';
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
  const passwordInput = useRef<ComponentRef<typeof Input>>(null);
  const submitting = useRef(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (signedIn) return <Redirect href="/" />;

  const submit = async () => {
    if (submitting.current || !email.trim() || !password) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) {
        if (__DEV__) console.warn(`[auth] sign-in â†’ ${result.error.status} ${result.error.code ?? ''}`);
        setError(errorMessage(result.error.code));
      }
    } catch {
      setError(errorMessage('NETWORK'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1">
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
        >
          <View className="w-full max-w-md self-center gap-5 px-2 py-5">
            <View className="items-center">
              {!keyboardOpen && (
                <Image
                  source={require('../../assets/cappadocia.jpg')}
                  accessible={false}
                  style={{ width: '100%', height: undefined, aspectRatio: 2.35, borderRadius: 20 }}
                  resizeMode="cover"
                />
              )}
              <View className={keyboardOpen ? 'self-center' : '-mt-5 self-center rounded-full bg-background px-6'}>
                <NativeText
                  className="text-center text-accent"
                  style={{
                    fontFamily: Platform.select({ ios: 'Snell Roundhand', android: 'cursive', default: 'cursive' }),
                    fontSize: keyboardOpen ? 32 : 46,
                    paddingHorizontal: 4,
                  }}
                >
                  {messages.appName}
                </NativeText>
              </View>
            </View>
            <View className="items-center gap-1">
              <Text type="h3" accessibilityRole="header" className="text-center">
                {messages.signIn.title}
              </Text>
              <Text className="text-center text-muted">{messages.signIn.subtitle}</Text>
            </View>
            <View className="gap-4">
              <TextField isRequired>
                <Label>{messages.signIn.email}</Label>
                <Input
                  testID="sign-in-email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={messages.signIn.emailPlaceholder}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInput.current?.focus()}
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="username"
                />
              </TextField>
              <TextField isRequired isInvalid={!!error}>
                <Label>{messages.signIn.password}</Label>
                <Input
                  testID="sign-in-password"
                  ref={passwordInput}
                  returnKeyType="go"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="current-password"
                  textContentType="password"
                  onSubmitEditing={() => void submit()}
                />
              </TextField>
              {error ? (
                <Text testID="sign-in-error" accessibilityLiveRegion="polite" className="text-center text-danger">
                  {error}
                </Text>
              ) : null}
            </View>
            <Button
              size="lg"
              testID="sign-in-submit"
              onPress={() => void submit()}
              isDisabled={busy || !email.trim() || !password}
            >
              {busy ? messages.signIn.submitting : messages.signIn.submit}
            </Button>
            <Text className="text-center text-sm text-muted">{messages.signIn.noAccount}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
