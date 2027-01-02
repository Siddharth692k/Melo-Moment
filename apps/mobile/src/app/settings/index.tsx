import { space } from '@melo/design';
import { SvgXml } from 'react-native-svg';
import { APP_QR_SVG, APP_URL } from '@/lib/app-qr';
import { openScreen } from '@/lib/open-screen';
import { router } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';
import { Card, RowLine, useRowBorder } from '@/components/Card';
import { Pressable } from '@/components/Pressable';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { Screen, ScreenScroll } from '@/components/Screen';
import { IS_SUPPORTED } from '@/lib/library';
import { useLook } from '@/lib/look';
import { APP_VERSION, behindText, CAN_UPDATE, useUpdate } from '@/lib/updates';
import { useTheme } from '@/theme/theme';

const INSTAGRAM_URL = 'https://www.instagram.com/melomomenthq/';

interface Row {
  icon: IconName;
  title: string;
  detail: string;
  go(): void;
}

/** Settings: a short list, one line per section (like WhatsApp); each opens its own page. */
export default function Settings() {
  const { colors } = useTheme();
  const glass = useLook() === 'glass';
  const border = useRowBorder();
  const update = useUpdate();
  const section = (s: 'appearance' | 'sound' | 'slideshow' | 'security' | 'backup' | 'storage' | 'updates') => () => openScreen({ pathname: '/settings/[section]', params: { section: s } });

  const main: Row[] = [
    { icon: 'photo', title: 'Appearance', detail: 'Theme, style, screen rotation', go: section('appearance') },
    { icon: 'sound', title: 'Sound and vibration', detail: 'Vibration and click sounds on taps', go: section('sound') },
    ...(IS_SUPPORTED
      ? ([
          { icon: 'music', title: 'Slideshow', detail: 'How fast a collection with a song moves on', go: section('slideshow') },
          { icon: 'lock', title: 'Privacy and security', detail: 'App lock, fingerprint, auto-lock', go: section('security') },
          { icon: 'share', title: 'Backup', detail: 'Google Drive, backup file', go: section('backup') },
          { icon: 'folderPlus', title: 'Import memories', detail: 'Memories and backups found on this phone', go: () => openScreen('/settings/import') },
          { icon: 'folder', title: 'Storage', detail: 'Space used, clear cache', go: section('storage') },
        ] as Row[])
      : []),
  ];
  const help: Row[] = [
    ...(CAN_UPDATE
      ? ([{ icon: 'download', title: 'Updates', detail: update ? `${behindText(update)}. Tap to update` : 'Check for a newer version', go: section('updates') }] as Row[])
      : []),
    { icon: 'play', title: 'How to use', detail: 'Guide and welcome tour', go: () => openScreen('/guide') },
    { icon: 'heart', title: 'Privacy policy', detail: 'What the app keeps, and where', go: () => openScreen('/privacy') },
    // Leaves the app: opens in Instagram, or the browser if it isn't installed.
    { icon: 'instagram', title: 'Instagram', detail: '@melomomenthq', go: () => void Linking.openURL(INSTAGRAM_URL).catch(() => {}) },
  ];

  const list = (rows: Row[]) => (
    <Card>
      {rows.map((r, i) => (
        <Pressable
          key={r.title}
          accessibilityRole="button"
          accessibilityLabel={`${r.title}. ${r.detail}`}
          onPress={r.go}
          style={({ pressed }) => [styles.row, i > 0 && border, { opacity: pressed ? 0.7 : 1 }]}
        >
          {i > 0 && <RowLine from={space.lg + 24 + space.lg} />}
          {glass ? (
            <View style={styles.plainIcon}>
              <Icon name={r.icon} size={24} color={colors.accentText} />
            </View>
          ) : (
            <View style={[styles.icon, { backgroundColor: colors.background }]}>
              <Icon name={r.icon} size={20} color={colors.accentText} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text variant="label">{r.title}</Text>
            <Text variant="caption" muted numberOfLines={1}>
              {r.detail}
            </Text>
          </View>
          <Icon name="chevron" size={20} color={colors.textMuted} />
        </Pressable>
      ))}
    </Card>
  );

  return (
    <Screen title="Settings" large onBack={() => router.back()}>
      {(top) => (
      <ScreenScroll title="Settings" top={top}>
        {list(main)}
        {list(help)}
        {/* Show it to a friend: scanning opens the website, where the download is. */}
        <Card style={styles.qr} accessible accessibilityLabel={`QR code for ${APP_URL}. A friend can scan it to get Melo Moment`}>
          <View style={styles.qrCode}>
            <SvgXml xml={APP_QR_SVG} width={132} height={132} />
          </View>
          <Text variant="label">Share Melo Moment</Text>
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            A friend can scan this with their phone’s camera to get the app.
          </Text>
        </Card>
        <Text variant="caption" muted style={{ textAlign: 'center' }}>
          Melo Moment {APP_VERSION}
        </Text>
      </ScreenScroll>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 68 },
  qr: { alignItems: 'center', gap: space.sm, padding: space.lg },
  qrCode: { backgroundColor: '#FFFFFF', padding: space.sm, borderRadius: 16 },
  plainIcon: { width: 24 + space.xs, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
