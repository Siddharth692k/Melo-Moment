import { radius, space } from '@melo/design';
import { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/Pressable';
import { useFullHeight } from '@/theme/layout';
import { useTheme } from '@/theme/theme';
import { useLook } from '@/lib/look';
import { Bead, usePanel } from './Glass';
import { GlassMenu, type MenuFrom } from './GlassMenu';
import type { IconName } from './Icon';
import { PopCard, PopDim, PopUp } from './PopUp';
import { Text } from './ui';

// The app's own popup, in the app's colours and type, replacing the system Alert.
// Same arguments as Alert.alert, so call sites read the same:
//   showDialog('Delete this memory?', 'This can’t be undone.', [{ text: 'Cancel', style: 'cancel' }, …])

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
  /** Only shown in the Glass style's menus (`from`), as is `detail`, a line that explains the choice. */
  icon?: IconName;
  detail?: string;
}

interface DialogRequest {
  title: string;
  message?: string;
  buttons: DialogButton[];
  from?: MenuFrom;
}

let current: DialogRequest | null = null;
const queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** With `from`, a list of choices grows out of that button or picture in the Glass style. */
export function showDialog(title: string, message?: string, buttons?: DialogButton[], from?: MenuFrom): void {
  const req = { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], from };
  if (current) queue.push(req);
  else current = req;
  emit();
}

function close() {
  current = queue.shift() ?? null;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => current;

/** Render once, near the root of the app. */
export function DialogHost() {
  const req = useSyncExternalStore(subscribe, snapshot, snapshot);
  const look = useLook();
  const menu = req?.from && look === 'glass' ? req : null;
  const question = menu ? null : req;
  // Back means cancel; a message with only an OK closes too.
  const back = question && (question.buttons.find((b) => b.style === 'cancel') ?? (question.buttons.length === 1 ? question.buttons[0] : undefined));
  return (
    <>
      {menu && <Menu req={menu} from={menu.from!} />}
      <PopUp open={question !== null} id={question} statusBarTranslucent onRequestClose={() => back && press(back)}>
        {question && <Question req={question} />}
      </PopUp>
    </>
  );
}

const press = (b: DialogButton) => {
  close();
  b.onPress?.();
};

function Menu({ req, from }: { req: DialogRequest; from: MenuFrom }) {
  const actions = req.buttons.filter((b) => b.style !== 'cancel');
  return (
    <GlassMenu
      from={from}
      label={req.title}
      note={actions.some((b) => b.detail) ? undefined : req.message}
      items={actions.map((b) => {
        const on = b.text.startsWith('✓ ');
        return {
          label: on ? b.text.slice(2) : b.text,
          icon: on ? 'check' : b.icon,
          detail: b.detail,
          selected: on || undefined,
          destructive: b.style === 'destructive',
          onPress: () => void b.onPress?.(),
        };
      })}
      onClose={close}
    />
  );
}

function Question({ req }: { req: DialogRequest }) {
  const { colors } = useTheme();
  const full = useFullHeight();
  const panel = usePanel(colors.surfaceRaised, CORNER);
  const cancel = req.buttons.find((b) => b.style === 'cancel');
  const actions = req.buttons.filter((b) => b !== cancel);
  // A list of choices (sorting, a memory's menu) reads as rows; a question as pill buttons.
  const list = actions.length > 3 || actions.some((b) => b.text.startsWith('✓ '));
  // The main pill: the risky one when there is one, otherwise the first choice.
  const main = actions.find((b) => b.style === 'destructive') ?? actions[0];

  return (
    <View style={[styles.backdrop, full, panel.glass && { backgroundColor: 'transparent' }]}>
      <PopDim />
      <Pressable
        feedback={false}
        style={StyleSheet.absoluteFill}
        onPress={() => cancel && press(cancel)}
        accessibilityLabel={cancel ? cancel.text : undefined}
        accessible={!!cancel}
      />
      <PopCard style={[styles.card, panel.box]} accessibilityViewIsModal accessibilityRole="alert">
        {panel.back}
        <Text variant="title">{req.title}</Text>
        {req.message ? (
          <Text variant="caption" muted style={styles.message}>
            {req.message}
          </Text>
        ) : null}

        {list ? (
          <View style={styles.list}>
            {actions.map((b) => {
              const on = b.text.startsWith('✓ ');
              const color = b.style === 'destructive' ? colors.alert : on ? colors.accentText : colors.text;
              return (
                <Pressable
                  key={b.text}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => press(b)}
                  style={({ pressed }) => [styles.listRow, { borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text variant={on ? 'label' : 'body'} color={color}>
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.pills}>
            {actions.map((b) => {
              const filled = b === main;
              const danger = b.style === 'destructive';
              const fill = filled ? (danger ? colors.alertFill : colors.primary) : 'transparent';
              const ink = filled ? (danger ? '#FFFFFF' : colors.onPrimary) : danger ? colors.alert : colors.text;
              return (
                <Pressable
                  key={b.text}
                  accessibilityRole="button"
                  onPress={() => press(b)}
                  style={({ pressed }) => [
                    styles.pill,
                    { backgroundColor: fill, borderColor: filled ? fill : colors.border, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  {filled && <Bead color={fill} />}
                  <Text variant="label" color={ink}>
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {cancel ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => press(cancel)}
            hitSlop={6}
            style={({ pressed }) => [list ? styles.cancelRight : styles.cancelCentre, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text variant="body" muted>
              {cancel.text}
            </Text>
          </Pressable>
        ) : null}
      </PopCard>
    </View>
  );
}

const CORNER = 32;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0000008C', justifyContent: 'center', padding: space.xl },
  card: {
    borderRadius: radius.sheet - 6,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.md,
    gap: space.sm,
    shadowColor: '#1B1420',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  message: { marginBottom: space.xs },
  pills: { gap: space.sm, marginTop: space.sm },
  pill: { minHeight: 48, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  cancelCentre: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: space.xs },
  list: { marginTop: space.xs },
  listRow: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  cancelRight: { minHeight: 44, alignSelf: 'flex-end', justifyContent: 'center', paddingHorizontal: space.xs },
});
