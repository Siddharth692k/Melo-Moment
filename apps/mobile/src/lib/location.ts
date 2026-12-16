// "Use my location": finds where the phone is and turns it into a few place names to choose
// from. Only a name is ever kept; the coordinates are dropped as soon as the names are found.
import * as Location from 'expo-location';
import { MeloStore } from '../../modules/melo-store';

/** A friendly reason the place couldn't be found, ready to show. */
export class PlaceError extends Error {}

const TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new PlaceError('Finding your location took too long. Try again, or type the place.')), ms))]);
}

/** Up to four names for where the phone is now, best first ("Baga Beach, Goa", "Goa, India"...). */
export async function placeNamesHere(): Promise<string[]> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new PlaceError(
      permission.canAskAgain
        ? 'Melo Moment needs location access to find the place. You can type it instead.'
        : 'Location access is off for Melo Moment. Turn it on in the phone’s Settings, or type the place.',
    );
  }
  if (!(await Location.hasServicesEnabledAsync())) throw new PlaceError('Location is turned off on this phone. Turn it on, or type the place.');

  const recent = await Location.getLastKnownPositionAsync({ maxAge: 2 * 60_000, requiredAccuracy: 500 });
  const position = recent ?? (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), TIMEOUT_MS));

  let addresses: Location.LocationGeocodedAddress[] = [];
  try {
    addresses = await withTimeout(
      Location.reverseGeocodeAsync({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      TIMEOUT_MS,
    );
  } catch (e) {
    if (e instanceof PlaceError) throw e;
  }
  const names = namesFor(addresses);
  if (names.length === 0) throw new PlaceError('Couldn’t find the name of this place. Check the internet connection, or type it.');
  return names;
}

/** Readable names from the phone's address lookup, most specific first, without repeats. */
export function namesFor(addresses: Location.LocationGeocodedAddress[]): string[] {
  const out: string[] = [];
  const add = (...parts: (string | null | undefined)[]) => {
    const clean = parts.map((p) => p?.trim()).filter((p): p is string => !!p);
    const unique = clean.filter((p, i) => clean.indexOf(p) === i);
    if (unique.length === 0) return;
    const name = unique.join(', ');
    if (!out.includes(name)) out.push(name);
  };
  for (const a of addresses.slice(0, 2)) {
    const city = a.city ?? a.subregion;
    // `name` is often a building or landmark; skip house numbers and plus codes.
    const place = a.name && a.name !== a.street && a.name !== a.streetNumber && !/^\d|\+/.test(a.name) ? a.name : null;
    if (place) add(place, city);
    if (a.district && a.district !== city) add(a.district, city);
    add(city, a.region);
    add(city ?? a.region, a.country);
  }
  return out.slice(0, 4);
}

/** A place suggested while typing. `label` is what gets saved. */
export interface PlaceSuggestion {
  key: string;
  label: string;
  /** The area, for the second line ("Mylapore, Chennai, Tamil Nadu"). */
  detail: string;
}

interface PhotonFeature {
  properties: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    street?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
}

/** Photon gets this long before its suggestions are skipped. */
const PHOTON_TIMEOUT_MS = 5_000;

/**
 * Places matching what's typed: the phone's own address lookup first, then Photon
 * (komoot's OpenStreetMap search) when it answers in time. Only the typed words are sent.
 * Rejects only when neither could answer.
 */
export async function searchPlaces(query: string, signal: AbortSignal): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const [phone, osm] = await Promise.allSettled([fromPhone(q), fromPhoton(q, signal)]);
  if (signal.aborted) return [];
  if (phone.status === 'rejected' && osm.status === 'rejected') throw new Error('Place search failed');
  const out: PlaceSuggestion[] = [];
  // OpenStreetMap knows the names of shops, malls and landmarks, so its places come first.
  for (const s of [...(osm.status === 'fulfilled' ? osm.value : []), ...(phone.status === 'fulfilled' ? phone.value : [])]) {
    if (!out.some((o) => o.label.toLowerCase() === s.label.toLowerCase())) out.push(s);
  }
  return out.slice(0, 6);
}

/** Unique, non-empty parts, leaving out ones already in the label. */
function areaOf(label: string, parts: (string | null | undefined)[]) {
  const clean = parts.filter((p): p is string => !!p && !label.includes(p));
  return clean.filter((p, i) => clean.indexOf(p) === i).join(', ');
}

async function fromPhone(q: string): Promise<PlaceSuggestion[]> {
  if (!MeloStore?.searchPlaces) return [];
  const found = await MeloStore.searchPlaces(q, 6);
  return found.flatMap((a, i) => {
    const town = a.city ?? a.subregion ?? a.region;
    // featureName is a landmark or building, or just a house number or plus code.
    const place = a.name && a.name !== a.street && a.name !== a.streetNumber && !/^\d|\+/.test(a.name) ? a.name : null;
    // The phone often answers a place's name with just its address: then the place is what you typed.
    const main = place ?? q;
    const label = town && !main.toLowerCase().includes(town.toLowerCase()) ? `${main}, ${town}` : main;
    return [{ key: `phone-${i}-${label}`, label, detail: areaOf(label, [a.street, a.district, town, a.region, a.country]) }];
  });
}

async function fromPhoton(q: string, outer: AbortSignal): Promise<PlaceSuggestion[]> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  outer.addEventListener('abort', stop);
  const timer = setTimeout(stop, PHOTON_TIMEOUT_MS);
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en`;
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Place search failed (${res.status})`);
    const data = (await res.json()) as { features?: PhotonFeature[] };
    return (data.features ?? []).flatMap((f) => {
      const p = f.properties;
      const main = p.name ?? p.street;
      if (!main) return [];
      const town = p.city ?? p.county ?? p.state;
      const label = town && town !== main ? `${main}, ${town}` : p.country && p.country !== main ? `${main}, ${p.country}` : main;
      return [{ key: `osm-${p.osm_type ?? ''}${p.osm_id ?? label}`, label, detail: areaOf(label, [p.district, town, p.state, p.country]) }];
    });
  } finally {
    clearTimeout(timer);
    outer.removeEventListener('abort', stop);
  }
}
