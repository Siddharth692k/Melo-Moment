import { router, useLocalSearchParams } from 'expo-router';
import { RefreshControl } from 'react-native';
import { AppearancePage, BackupPage, SecurityPage, SoundPage, StoragePage } from '@/components/settings/Sections';
import { SlideshowPage } from '@/components/settings/SlideshowPage';
import { UpdatesPage } from '@/components/settings/UpdatesPage';
import { SCAN_WIDTH, ScanButton } from '@/components/ScanButton';
import { Screen, ScreenScroll } from '@/components/Screen';
import { refreshUpdates, useRefreshing } from '@/lib/updates';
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
  const page = PAGES[section] ?? PAGES.appearance;
  const Page = page.Page;
  const updates = page === PAGES.updates;
  const refreshing = useRefreshing();
  return (
    <Screen title={page.title} large onBack={() => router.back()} side={SCAN_WIDTH} right={updates ? <ScanButton text="Refresh" loader="update" scanning={refreshing} label="Check for updates" onPress={() => void refreshUpdates()} /> : undefined}>
      {(top) => (
      <ScreenScroll
        title={page.title}
        top={top}
        refreshControl={updates ? <RefreshControl refreshing={false} onRefresh={() => void refreshUpdates()} colors={[colors.primary]} progressBackgroundColor={colors.surface} /> : undefined}
      >
        <Page />
      </ScreenScroll>
      )}
    </Screen>
  );
}
