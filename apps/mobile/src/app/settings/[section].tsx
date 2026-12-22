import { space } from '@melo/design';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppearancePage, BackupPage, SecurityPage, SoundPage, StoragePage } from '@/components/settings/Sections';
import { SlideshowPage } from '@/components/settings/SlideshowPage';
import { UpdatesPage } from '@/components/settings/UpdatesPage';
import { IconButton, Text } from '@/components/ui';
import { readable } from '@/theme/layout';
import { useTheme } from '@/theme/theme';

const PAGES = {
  appearance: { title: 'Appearance', Page: AppearancePage },
  sound: { title: 'Sound and vibration', Page: SoundPage },
  slideshow: { title: 'Slideshow', Page: SlideshowPage },
  security: { title: 'Privacy and security', Page: SecurityPage },
  backup: { title: 'Backup', Page: BackupPage },
  storage: { title: 'Storage', Page: StoragePage },
  updates: { title: 'Updates', Page: UpdatesPage },
} as const;

/** One Settings page (Appearance, Privacy and security, Backup, Storage, Updates). */
export default function SettingsSection() {
  const { section } = useLocalSearchParams<{ section: keyof typeof PAGES }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const page = PAGES[section] ?? PAGES.appearance;
  const Page = page.Page;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text variant="title">{page.title}</Text>
        <View style={{ width: 48 }} />
      </View>
      <ScrollView contentContainerStyle={[readable, { padding: space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }]}>
        <Page />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm, paddingBottom: space.sm },
});
