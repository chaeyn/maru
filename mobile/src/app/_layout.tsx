import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { useTheme } from '../components/theme';
import { boot } from '../lib/store';
import { loadLanguagePreference, useT } from '../i18n';
import { loadThemePreference } from '../lib/prefs';

export default function RootLayout() {
  const t = useTheme();
  const scheme = useColorScheme();

  const { t: tr } = useT();

  useEffect(() => {
    void loadThemePreference();
    void loadLanguagePreference();
    void boot();
  }, []);

  return (
    <>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.pane },
          headerShadowVisible: false,
          headerTintColor: t.text,
          headerTitleStyle: { fontWeight: '600', fontSize: 17 },
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: t.pane },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="pair" options={{ title: tr('pair.title') }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="approvals" options={{ headerShown: false }} />
        <Stack.Screen name="settings/index" options={{ headerShown: false }} />
        <Stack.Screen name="settings/[section]" options={{ headerShown: false }} />
        <Stack.Screen name="bot/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="bot/model" options={{ headerShown: false }} />
        <Stack.Screen name="bot/file" options={{ headerShown: false }} />
        <Stack.Screen name="new/index" options={{ headerShown: false }} />
        <Stack.Screen name="new/team" options={{ headerShown: false }} />
        <Stack.Screen name="new/bot" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
