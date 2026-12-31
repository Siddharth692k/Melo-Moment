import { radius, space } from '@melo/design';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { PrimaryButton, Text } from '@/components/ui';
import { APP_URL } from '@/lib/app-qr';
import { formatDay } from '@/lib/format';
import { loadSettings, saveSettings } from '@/lib/settings';
import { APP_VERSION, askGoBack, behindText, missed, refreshUpdates, startUpdate, updateNote, useLastCheck, useRefreshing, useUpdate, useUpdateProgress, useWayBack, useWentBack } from '@/lib/updates';
import { useTheme } from '@/theme/theme';
import { Group, ToggleRow } from './Sections';

/** Older missed versions stay behind "Show all". */
const FEW = 3;

/** Settings › Updates: how far behind this phone is, what it missed, and the update itself. */
export function UpdatesPage() {
  const { colors } = useTheme();
  const router = useRouter();
  const release = useUpdate();
  const back = useWayBack();
  const wentBack = useWentBack();
  const lastCheck = useLastCheck();
  const downloading = useUpdateProgress() !== null;
  const checking = useRefreshing();
  const [all, setAll] = useState(false);
  const [daily, setDaily] = useState(() => loadSettings().updateCheck);
  const versions = release ? missed(release) : [];

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  return (
    <>
      <View style={card}>
        <Text variant="title">{release ? behindText(release) : wentBack ? `You went back to ${APP_VERSION}` : lastCheck ? 'You’re up to date' : `Melo Moment ${APP_VERSION}`}</Text>
        <Text muted>{release ? `You have ${APP_VERSION}. The newest is ${release.version}.` : wentBack ? 'The next version is offered here as soon as it’s out.' : lastCheck ? `Melo Moment ${APP_VERSION} is the newest version.` : 'The version on this phone.'}</Text>
        {lastCheck > 0 && (
          <Text variant="caption" muted>
            {`Last checked ${formatDay(new Date(lastCheck))}`}
          </Text>
        )}
      </View>

      <View style={{ gap: space.sm }}>
        {release && <PrimaryButton label={`Update to ${release.version}`} loader="update" busy={downloading} onPress={() => void startUpdate(release)} />}
        {release && (
          <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
            {updateNote(release)}
          </Text>
        )}
        <PrimaryButton label="Check for updates" variant="secondary" loader="update" busy={checking} onPress={() => void refreshUpdates()} />
      </View>

      {versions.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text variant="label" muted style={{ paddingHorizontal: space.xs }}>
            What you’ll get
          </Text>
          <View style={[card, { gap: space.lg }]}>
            {(all ? versions : versions.slice(0, FEW)).map((v) => (
              <View key={v.versionCode} style={{ gap: space.xs }}>
                <View style={styles.head}>
                  <Text variant="label">{v.version}</Text>
                  {v.date ? (
                    <Text variant="caption" muted>
                      {formatDay(new Date(`${v.date}T00:00:00`))}
                    </Text>
                  ) : null}
                </View>
                {v.notes.map((n) => (
                  <View key={n} style={styles.note}>
                    <Text muted>•</Text>
                    <Text style={{ flex: 1 }}>{n}</Text>
                  </View>
                ))}
              </View>
            ))}
            {!all && versions.length > FEW && (
              <Pressable accessibilityRole="button" onPress={() => setAll(true)} hitSlop={8}>
                <Text variant="label" color={colors.accentText}>{`Show all ${versions.length} versions`}</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      <Group note="While you use it, the app asks the Melo Moment website every 6 hours at most for the newest version. Nothing about you or your memories is sent, and nothing installs without your OK.">
        <ToggleRow
          first
          label="Tell me about new versions"
          detail="A pop-up on the home screen"
          value={daily}
          onChange={(v) => {
            saveSettings({ ...loadSettings(), updateCheck: v });
            setDaily(v);
          }}
        />
      </Group>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${APP_URL}updates`).catch(() => {})} hitSlop={8} style={{ paddingHorizontal: space.xs }}>
        <Text variant="label" color={colors.accentText}>
          What’s new in every version, on the website
        </Text>
      </Pressable>

      {back && (
        <View style={{ gap: space.sm }}>
          <Text variant="label" muted style={{ paddingHorizontal: space.xs }}>
            Trouble with this version?
          </Text>
          <PrimaryButton label={`Go back to ${back.version}`} variant="secondary" loader="update" busy={downloading} onPress={() => askGoBack(back, () => router.push('/settings/backup'))} />
          <Text variant="caption" muted style={{ paddingHorizontal: space.xs }}>
            {updateNote(back)}
          </Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.xs },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  note: { flexDirection: 'row', gap: space.sm },
});
