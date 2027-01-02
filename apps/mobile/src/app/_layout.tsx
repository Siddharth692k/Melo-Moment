import { fonts } from '@melo/design';
import { setAudioModeAsync } from 'expo-audio';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { DialogHost } from '@/components/Dialog';
import { GlassApp } from '@/components/Glass';
import { FlightHost } from '@/components/PhotoFlight';
import { useLook } from '@/lib/look';
import { ToastHost } from '@/components/Toast';
import { VideoProgressHost } from '@/components/ShareMemory';
import { UpdateHost } from '@/components/UpdateHost';
import { noteActivity, idleMs } from '@/lib/activity';
import { hasOpenLocks, refreshLibrary, relockAll } from '@/lib/library-store';
import { AppLockGate } from '@/components/AppLockGate';
import { lockAppIfOn } from '@/lib/app-lock';
import { maybeAutoBackup } from '@/lib/drive-backup';
import { applyRotation } from '@/lib/rotation';
import { loadSettings } from '@/lib/settings';
import { AppThemeProvider, useTheme } from '@/theme/theme';

SplashScreen.preventAutoHideAsync();

// Screen rotation as chosen in Settings (by default phones upright, tablets free).
applyRotation(loadSettings().rotation);
// The app lock (if set and on) closes the app until it's unlocked.
void lockAppIfOn();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.regular]: require('../../assets/fonts/Onest_400Regular.ttf'),
    [fonts.medium]: require('../../assets/fonts/Onest_500Medium.ttf'),
    [fonts.semiBold]: require('../../assets/fonts/Onest_600SemiBold.ttf'),
    [fonts.bold]: require('../../assets/fonts/Onest_700Bold.ttf'),
  });

  useEffect(() => {
    refreshLibrary();
    let leftAt = 0;
    // Pick up changes made in a file manager while the app was in the background.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        refreshLibrary();
        setTimeout(() => void maybeAutoBackup(), 10_000);
      }
      // Leaving the app locks every locked memory again (ARCHITECTURE.md §6.3).
      else if (s === 'background') {
        relockAll();
        leftAt = Date.now();
      }
      // The app lock closes after more than 30 s away: picking a photo or a song, signing
      // in to Google or sharing also leave the app for a moment, and shouldn't ask again.
      if (s === 'active' && leftAt && Date.now() - leftAt > 30_000) void lockAppIfOn();
      if (s === 'active') leftAt = 0;
    });
    // Google Drive: the daily automatic backup, a little after start-up.
    const firstBackup = setTimeout(() => void maybeAutoBackup(), 15_000);
    // Auto-lock: open locked memories close after the idle time chosen in Settings.
    const timer = setInterval(() => {
      const minutes = loadSettings().autoLockMinutes;
      if (minutes > 0 && hasOpenLocks() && idleMs() > minutes * 60_000) relockAll();
    }, 15_000);
    // Memories should play even when the phone is on silent. They play without asking Android
    // for audio focus, so calls never block them; lib/audio-focus.ts pauses other music.
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
    return () => {
      sub.remove();
      clearInterval(timer);
      clearTimeout(firstBackup);
    };
  }, []);

  if (!fontsLoaded && !fontError) return null; // the native splash stays up meanwhile

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppThemeProvider>
          <App />
        </AppThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function App() {
  const { scheme, colors } = useTheme();
  const look = useLook();
  const still = useReducedMotion();
  const [splashDone, setSplashDone] = useState(false);
  const navTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;

  // First launch: show the tour once the splash has finished.
  useEffect(() => {
    if (splashDone && !loadSettings().tourSeen) router.push('/tour');
  }, [splashDone]);

  return (
    <ThemeProvider
      value={{
        ...navTheme,
        colors: { ...navTheme.colors, background: colors.background, card: colors.surface, text: colors.text, border: colors.border, primary: colors.primary },
      }}
    >
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* The animated splash's first frame equals the native splash, so hiding it on layout is seamless. */}
      {/* Any touch in the app counts as activity for auto-lock. */}
      <View style={{ flex: 1 }} onLayout={() => SplashScreen.hide()} onTouchStart={noteActivity}>
        <GlassApp>
        {/* Glass: the page behind darkens as it moves aside, over this black. */}
        <View style={[{ flex: 1 }, look === 'glass' && { backgroundColor: '#000' }]}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            // iPhone-style: a new screen slides in from the right, and going back
            // (the back gesture from either edge) slides it away to the right.
            // Glass has a longer, softer slide from the right of its own, under the name of one the
            // app doesn't use otherwise (plugins/with-glass-slides.js).
            animation: look !== 'glass' ? 'ios_from_right' : still ? 'fade' : Platform.OS === 'android' ? 'ios_from_left' : 'default',
          }}
        >
          <Stack.Screen name="index" />
          {/* Glass: a panel over the page it was opened from (GlassSheet), which moves by itself. */}
          <Stack.Screen
            name="create"
            options={look === 'glass' ? { presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } } : { presentation: 'modal' }}
          />
          <Stack.Screen
            name="edit/[id]"
            options={look === 'glass' ? { presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } } : { presentation: 'modal' }}
          />
          <Stack.Screen name="memory/[id]" options={{ animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
          <Stack.Screen name="collection/[folder]" />
          <Stack.Screen name="favorites" />
          <Stack.Screen name="settings/index" />
          <Stack.Screen name="settings/[section]" />
          <Stack.Screen name="settings/import" />
          <Stack.Screen name="open" options={{ animation: 'fade' }} />
          <Stack.Screen name="tour" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
          <Stack.Screen name="guide" />
          <Stack.Screen name="privacy" />
        </Stack>
        </View>
        </GlassApp>
        <FlightHost />
        <ToastHost />
        <VideoProgressHost />
        <UpdateHost ready={splashDone} />
        <DialogHost />
        <AppLockGate />
        {!splashDone && <AnimatedSplash scheme={scheme} onDone={() => setSplashDone(true)} />}
      </View>
    </ThemeProvider>
  );
}
