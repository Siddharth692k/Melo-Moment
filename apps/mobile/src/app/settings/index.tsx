import { radius, space } from '@melo/design';
import { SvgXml } from 'react-native-svg';
import { APP_QR_SVG, APP_URL } from '@/lib/app-qr';
import { openScreen } from '@/lib/open-screen';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/Icon';
import { IconButton, Text } from '@/components/ui';
import { IS_SUPPORTED } from '@/lib/library';
import { APP_VERSION, behindText, CAN_UPDATE, useUpdate } from '@/lib/updates';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

interface Row {
  icon: IconName;
  title: string;
  detail: string;
  go(): void;
}

/** Settings: a short list, one line per section (like WhatsApp); each opens its own page. */
export default function Settings() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const update = useUpdate();
  const section = (s: 'appearance' | 'sound' | 'slideshow' | 'security' | 'backup' | 'storage' | 'updates') => () => openScreen({ pathname: '/settings/[section]', params: { section: s } });

  const main: Row[] = [
    { icon: 'photo', title: 'Appearance', detail: 'Theme, screen rotation', go: section('appearance') },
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
  ];

  const list = (rows: Row[]) => (
    <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {rows.map((r, i) => (
        <Pressable
          key={r.title}
          accessibilityRole="button"
          accessibilityLabel={`${r.title}. ${r.detail}`}
          onPress={r.go}
          style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={[styles.icon, { backgroundColor: colors.background }]}>
            <Icon name={r.icon} size={20} color={colors.accentText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="label">{r.title}</Text>
            <Text variant="caption" muted numberOfLines={1}>
              {r.detail}
            </Text>
          </View>
          <Icon name="chevron" size={20} color={colors.textMuted} />
        </Pressable>
      ))}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">Settings</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={[readable, { padding: space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }]}>
        {list(main)}
        {list(help)}
        {/* Show it to a friend: scanning opens the website, where the download is. */}
        <View style={[styles.qr, { backgroundColor: colors.surface, borderColor: colors.border }]} accessible accessibilityLabel={`QR code for ${APP_URL}. A friend can scan it to get Melo Moment`}>
          <View style={styles.qrCode}>
            <SvgXml xml={APP_QR_SVG} width={132} height={132} />
          </View>
          <Text variant="label">Share Melo Moment</Text>
          <Text variant="caption" muted style={{ textAlign: 'center' }}>
            A friend can scan this with their phone’s camera to get the app.
          </Text>
        </View>
        <Text variant="caption" muted style={{ textAlign: 'center' }}>
          Melo Moment {APP_VERSION}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 68 },
  qr: { alignItems: 'center', gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth },
  qrCode: { backgroundColor: '#FFFFFF', padding: space.sm, borderRadius: radius.card },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
