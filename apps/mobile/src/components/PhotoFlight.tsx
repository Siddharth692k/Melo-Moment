import { Image, type ImageSource } from 'expo-image';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { Memory } from '@/lib/library';
import { useLook } from '@/lib/look';
import { shapeOf } from '@/lib/photo-shape';
import { CoverImage } from './CoverImage';
import type { MenuAnchor } from './GlassMenu';

// Opening a memory in the Glass style: its picture grows from its place on the page to the whole
// screen, and goes back there when the memory is closed. The pages only fade; the picture flies
// over them (FlightHost, above all pages) and its place on the page stays empty meanwhile.
// Without a place to go to (scrolled away, deleted) there is only the fade.

interface Flight {
  way: 'open' | 'close';
  /** Which picture on the page: see flightKey. */
  key: string;
  memory: Memory;
  at: MenuAnchor;
  corner: number;
  /** Width by height of the whole photo. */
  shape: number;
  /** The photo on the memory's page; its tile shows the cover. */
  photo?: ImageSource;
  /** Arrived: the page shows its own picture again, and this one fades off it. */
  landed: boolean;
}

let flight: Flight | null = null;
let on = false;
/** Until when closing a memory only fades. */
let stayUntil = 0;
const listeners = new Set<() => void>();
const set = (f: Flight | null) => {
  flight = f;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The same memory can be on a page twice (all memories, favourites). */
const flightKey = (id: string, list?: string) => `${list ?? ''}:${id}`;

interface Tile {
  view: HostInstance;
  corner: number;
  /** Where it was when it was tapped; the page underneath doesn't move. */
  at?: MenuAnchor & { screen: string };
}
const tiles = new Map<string, Tile>();

/** For a memory's picture on a page: give it `ref`, hide it while `away`, and open with `open`. */
export function useFlightTile(memory: Memory, list: string | undefined, corner: number, view: { current: HostInstance | null }) {
  const key = flightKey(memory.id, list);
  const away = useSyncExternalStore(subscribe, () => flight?.key === key && !flight.landed);
  const { width, height } = useWindowDimensions();
  useEffect(() => {
    if (!view.current) return;
    const tile: Tile = { view: view.current, corner };
    tiles.set(key, tile);
    return () => {
      if (tiles.get(key) === tile) tiles.delete(key);
    };
  }, [key, corner, view]);
  /** `go` opens the page, and says whether it did. */
  const open = (go: () => boolean) => {
    const tile = tiles.get(key);
    const shape = shapeOf(memory.id);
    if (!on || !tile || !shape) return void go();
    tile.view.measureInWindow((x, y, w, h) => {
      if (!go() || w < 1) return;
      tile.at = { x, y, width: w, height: h, screen: `${width}x${height}` };
      set({ way: 'open', key, memory, at: tile.at, corner, shape, landed: false });
    });
  };
  return { away, open };
}

/** The memory's page hides its own photo until the one flying there has arrived. */
export function useArriving(id: string): boolean {
  return useSyncExternalStore(subscribe, () => flight?.way === 'open' && flight.memory.id === id && !flight.landed);
}

/** Right before leaving a memory that is gone by now (deleted, locked): there's no place to go back to. */
export function noFlightBack(): void {
  stayUntil = Date.now() + 1000;
}

interface Leaving {
  memory: Memory;
  list?: string;
  /** The photo in view. */
  photo: ImageSource;
}

/** When the memory's page closes, however that happens, its photo goes back to its tile. */
export function useFlightBack(now: Leaving | null): void {
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const latest = useRef(() => {});
  useEffect(() => {
    latest.current = () => now && flyBack(now, { width, height, top, bottom: bottom + 40 });
  });
  useLayoutEffect(
    () => () => {
      // The newest one, on purpose: what is in view as it closes.
      latest.current();
    },
    [],
  );
}

/** Only if that place is on the screen. */
function flyBack({ memory, list, photo }: Leaving, screen: { width: number; height: number; top: number; bottom: number }): void {
  const key = flightKey(memory.id, list);
  const tile = tiles.get(key);
  const shape = shapeOf(photo.uri ?? '') ?? shapeOf(memory.id);
  if (Date.now() < stayUntil || !on || !tile || !shape) return;
  const start = (at: MenuAnchor) => {
    const middle = at.y + at.height / 2;
    if (at.width < 1 || middle < screen.top || middle > screen.height - screen.bottom || at.x + at.width < 0 || at.x > screen.width) return;
    set({ way: 'close', key, memory, at, corner: tile.corner, shape, photo, landed: false });
  };
  if (tile.at?.screen === `${screen.width}x${screen.height}`) start(tile.at);
  else tile.view.measureInWindow((x, y, width, height) => start({ x, y, width, height }));
}

/** Render once, over the app's pages. */
export function FlightHost() {
  const f = useSyncExternalStore(subscribe, () => flight);
  const glass = useLook() === 'glass';
  const still = useReducedMotion();
  useEffect(() => {
    on = glass && !still;
  }, [glass, still]);
  return f && <Flying key={`${f.way}${f.key}`} flight={f} />;
}

const SOFT = Easing.bezier(0.32, 0.72, 0, 1);
/** Covers of files with the Melo mark show a little less than all of the picture (CoverImage). */
const PAST_MARK = 0.085;

function Flying({ flight: f }: { flight: Flight }) {
  const { width: W, height: H } = useWindowDimensions();
  const { at, corner, shape, way, landed, memory, photo } = f;
  const open = way === 'open';
  // 0: on its tile, 1: the whole screen.
  const p = useSharedValue(open ? 0 : 1);
  const off = useSharedValue(1);
  const [ready, setReady] = useState(false);
  const current = useRef(f);
  useEffect(() => {
    current.current = f;
  }, [f]);

  // How the whole photo lies on the screen.
  const width = Math.min(W, H * shape);
  const height = width / shape;
  const past = memory.manifest.cover?.mark ? PAST_MARK : 0;

  useEffect(() => {
    const land = () => {
      if (flight === current.current) set({ ...current.current, landed: true });
    };
    p.set(
      withTiming(open ? 1 : 0, { duration: open ? 400 : 360, easing: SOFT }, () => {
        scheduleOnRN(land);
      }),
    );
  }, [p, open]);
  useEffect(() => {
    if (!landed) return;
    const gone = () => {
      if (flight === f) set(null);
    };
    off.set(
      withTiming(0, { duration: open ? 220 : 140 }, () => {
        scheduleOnRN(gone);
      }),
    );
  }, [landed, off, f, open]);

  // The frame goes from the tile to the photo's place; the photo inside always fills it.
  const frame = useAnimatedStyle(() => {
    const v = p.get();
    const mix = (a: number, b: number) => a + (b - a) * v;
    return {
      opacity: Math.min(1, off.get() * 2),
      left: mix(at.x, (W - width) / 2),
      top: mix(at.y, (H - height) / 2),
      width: mix(at.width, width),
      height: mix(at.height, height),
      borderRadius: corner * (1 - v),
    };
  });
  const inside = useAnimatedStyle(() => {
    const v = p.get();
    const w = at.width + (width - at.width) * v;
    const h = at.height + (height - at.height) * v;
    const more = past * (1 - v);
    return {
      transform: [
        { translateX: (w - width) / 2 + (w * more) / 2 },
        { translateY: (h - height) / 2 + (h * more) / 2 },
        { scale: Math.max(w / width, h / height) * (1 + more) },
      ],
    };
  });
  // The page behind darkens as the photo grows, however long the memory's page takes to come.
  const dark = useAnimatedStyle(() => ({ opacity: p.get() * Math.max(0, off.get() * 2 - 1) }));
  // Closing: the page is still fading, with its own photo on it. Only one should be seen.
  const hide = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get() * 2.5) }));
  const over = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get() * 1.6) }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      {open && <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, dark]} />}
      {!open && ready && <Animated.View style={[styles.frame, { left: (W - width) / 2, top: (H - height) / 2, width, height, backgroundColor: '#000' }, hide]} />}
      <Animated.View style={[styles.frame, frame]}>
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width, height }, inside]}>
          <CoverImage memory={memory} whole style={StyleSheet.absoluteFill} />
          {photo && (
            <Animated.View style={[StyleSheet.absoluteFill, over]}>
              <Image source={photo} style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]} contentFit="cover" onLoad={() => setReady(true)} />
            </Animated.View>
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({ frame: { position: 'absolute', overflow: 'hidden' } });
