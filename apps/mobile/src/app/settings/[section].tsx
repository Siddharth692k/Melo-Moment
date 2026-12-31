import { space } from '@melo/design';
import { router, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppearancePage, BackupPage, SecurityPage, SoundPage, StoragePage } from '@/components/settings/Sections';
import { SlideshowPage } from '@/components/settings/SlideshowPage';
import { UpdatesPage } from '@/components/settings/UpdatesPage';
import { SCAN_WIDTH, ScanButton } from '@/components/ScanButton';
import { Screen } from '@/components/Screen';
import { refreshUpdates, useRefreshing } from '@/lib/updates';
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
  const updates = page === PAGES.updates;
  const refreshing = useRefreshing();
  return (
    <Screen title={page.title} onBack={() => router.back()} side={SCAN_WIDTH} right={updates ? <ScanButton text="Refresh" loader="update" scanning={refreshing} label="Check for updates" onPress={() => void refreshUpdates()} /> : undefined}>
      {(top) => (
      <ScrollView
        refreshControl={updates ? <RefreshControl refreshing={false} onRefresh={() => void refreshUpdates()} colors={[colors.primary]} progressBackgroundColor={colors.surface} /> : undefined}
        contentContainerStyle={[readable, { padding: space.lg, paddingTop: top + space.lg, gap: space.xl, paddingBottom: insets.bottom + space.xxl }]}
      >
        <Page />
      </ScrollView>
      )}
    </Screen>
  );
}
