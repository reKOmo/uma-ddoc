// Banner files load only when a page asks for them.
import { cards } from '../../tierlist/cards.ts';
import { SERVERS } from '../lib/servers.ts';
import { type ArtBannerFile, withArt } from '../lib/gametora.ts';
import { withPredicted } from './events.ts';
import { type Counterpart, type Entry, bannerEntries, eventEntries, linkFreeScouts } from './entries.ts';
import { globalProgress } from './globalProgress.ts';
import { type JapaneseNames, japaneseEntries, translateEntries } from './translate.ts';
import { type Language, loadTranslations, toJapanese } from '../lib/translations.ts';
import { memoAsync } from '../lib/memo.ts';
import { optionalJson } from '../lib/optional.ts';
import type { BannerFile } from '../../shared/schemas/banner.ts';
import type {
  EventPairsFile,
  EventsFile,
  GameEvent,
  PredictedEvent,
  PredictedEventsFile,
} from '../../shared/schemas/event.ts';

type Server = keyof typeof SERVERS;
type BannerName = 'global' | 'jp';
type Banners = Pick<ArtBannerFile, 'characters' | 'cards'>;
export type Mark = { key: string; at: number; window: { from: number; to: number; open: boolean } | null };

const BANNERS = {
  global: () => import('../../data/global_banners.json'), // ours: seeded from GameTora, kept up from the news
  jp: () => import('../../data/jp_banners.json'), // ours: GameTora's history + the JP news (scripts/lib/banners/jp.ts)
};
const PREDICTED: Partial<Record<BannerName, () => Promise<BannerFile | null>>> = {
  global: optionalJson(
    import.meta.glob<BannerFile>('../../generated/predicted_global_banners.json', { import: 'default' })
  ),
};

// Every loader is cached (by its arguments): the card page and the Timeline ask for the same files from several places.
// The files store no GameTora URLs: withArt() adds the art.
const loadRealBanners = memoAsync(
  (name: BannerName): Promise<ArtBannerFile> =>
    // TODO(ts): a JSON import's type is wider than the schema (strings for enums); test/data/schemas.test.ts checks it
    BANNERS[name]().then((m) => withArt(m.default as BannerFile, name, cards))
);

const loadPredictedBanners = memoAsync(async (name: BannerName): Promise<ArtBannerFile | null> => {
  const file = await PREDICTED[name]?.();
  return file ? withArt(file, 'jp', cards) : null;
});

export const loadBanners = memoAsync(async (name: BannerName): Promise<Banners> => {
  const [real, predicted] = await Promise.all([loadRealBanners(name), loadPredictedBanners(name)]);
  if (!predicted) return real;
  // A banner the news announced after the last predict-gl run is in both: the real one wins.
  const known = bannerIds(real);
  const unknown = <T extends { id: string | number }>(list: T[]): T[] => list.filter((b) => !known.has(String(b.id)));
  return {
    characters: [...real.characters, ...unknown(predicted.characters)],
    cards: [...real.cards, ...unknown(predicted.cards)],
  };
});

const EVENTS = {
  global: () => import('../../data/global_events.json'),
  jp: () => import('../../data/jp_events.json'),
};
const PREDICTED_EVENTS: Partial<Record<BannerName, () => Promise<PredictedEventsFile | null>>> = {
  global: optionalJson(
    import.meta.glob<PredictedEventsFile>('../../generated/predicted_global_events.json', { import: 'default' })
  ),
};
const loadEvents = memoAsync(async (name: BannerName): Promise<EventsFile> => {
  const [real, predicted] = await Promise.all([
    // TODO(ts): a JSON import's type is wider than the schema (strings for enums); test/data/schemas.test.ts checks it
    EVENTS[name]().then((m) => m.default as EventsFile),
    PREDICTED_EVENTS[name]?.(),
  ]);
  return predicted ? withPredicted(real, predicted.events) : real;
});

// `open`: the window's end is only predicted.
// i18n: timeline.mark.<key>.button / .title / .line.
const MARKS: Partial<Record<Server, (jp: Banners) => Promise<Mark[]>>> = {
  jp: async (jp) => {
    const [global, predicted] = await globalBanners();
    const progress = globalProgress({ global, predicted, jp });
    if (!progress) return [];
    const { estimate, from, to, toKnown } = progress;
    return [{ key: 'global', at: estimate, window: { from, to, open: !toKnown } }];
  },
};

// Global's banners, real and predicted (JP's marks and counterparts both read them).
const globalBanners = (): Promise<[ArtBannerFile, ArtBannerFile | null]> =>
  Promise.all([loadRealBanners('global'), loadPredictedBanners('global')]);

// Optional: without it, real events have no counterpart.
const loadPairsFile = optionalJson(
  import.meta.glob<EventPairsFile>('../../generated/event_pairs.json', { import: 'default' })
);
// (a rejected pair still counts as one event for the predictions, which neither predict its JP side nor anchor on it)
const loadPairs = async (): Promise<{ gl: string; jp: string }[]> => {
  const file = await loadPairsFile();
  return file ? [...file.pairs, ...file.rejected] : [];
};
const bannerIds = (...files: (Banners | null | undefined)[]): Set<string> =>
  new Set(files.flatMap((f) => (f ? [...f.characters, ...f.cards] : [])).map((b) => String(b.id)));

// The same banner or event on the other server: own id → the other's id. Banners share their gacha id across
// servers; events are paired (PAIRS), and a predicted Global event is a JP one (`jp_id`, parts too: on JP, its
// predicted Global copy is 'jp-<id>').
type Counterparts = (banners: Banners, events: (GameEvent | PredictedEvent)[]) => Promise<Map<string, string>>;
const COUNTERPARTS: Record<Server, Counterparts> = {
  gl: async (banners, events) => {
    const [jp, pairs] = await Promise.all([loadRealBanners('jp'), loadPairs()]);
    const jpBanners = bannerIds(jp);
    const map = new Map<string, string>();
    for (const id of bannerIds(banners)) if (jpBanners.has(id)) map.set(id, id);
    for (const pair of pairs) map.set(pair.gl, pair.jp);
    for (const event of events) if ('jp_id' in event && event.jp_id) map.set(event.id, event.jp_id);
    return map;
  },
  jp: async (banners) => {
    const [[global, predicted], pairs, predictedEvents] = await Promise.all([
      globalBanners(),
      loadPairs(),
      PREDICTED_EVENTS.global?.() ?? null,
    ]);
    const globalIds = bannerIds(global, predicted);
    const map = new Map<string, string>();
    for (const id of bannerIds(banners)) if (globalIds.has(id)) map.set(id, id);
    // a JP banner Global runs as part of another one (`merges`)
    for (const b of [...global.characters, ...global.cards])
      for (const m of b.merges ?? []) if (String(m.id) !== String(b.id)) map.set(String(m.id), String(b.id));
    for (const event of predictedEvents?.events ?? []) map.set(event.jp_id, event.id);
    for (const pair of pairs) map.set(pair.jp, pair.gl); // Global's own event over a prediction of it
    return map;
  },
};
const OTHER: Record<Server, Server> = { gl: 'jp', jp: 'gl' };

const loadFiles = (server: Server): Promise<[Banners, EventsFile]> => {
  // TODO(ts): servers.ts is still untyped, so its banners are plain strings (the names in BannerName)
  const name = SERVERS[server].banners as BannerName;
  return Promise.all([loadBanners(name), loadEvents(name)]);
};
// `language`: the names' (src/lib/translations.ts), as the files write them by default.
type Options = { now?: number; language?: Language };
async function toEntries(server: Server, banners: Banners, events: EventsFile, options: Options): Promise<Entry[]> {
  const { now = Date.now(), language } = options;
  const entries = linkFreeScouts([...bannerEntries(banners, { now }), ...eventEntries(events, { cards, now })]);
  if (!language) return entries;
  if (toJapanese(language)) return japaneseEntries(entries, await japaneseNames());
  return translateEntries(entries, { tl: await loadTranslations(), language, cards, server });
}

// JP's names for Global's banners (the same gacha id), trainees and paired events.
async function japaneseNames(): Promise<JapaneseNames> {
  const [jp, events, pairs] = await Promise.all([loadRealBanners('jp'), loadEvents('jp'), loadPairs()]);
  const jpBanners = [...jp.characters, ...jp.cards];
  const eventNames = new Map(events.flatMap((e) => (e.name ? [[e.id, e.name] as const] : [])));
  return {
    cards,
    banners: new Map(jpBanners.flatMap((b) => (b.name ? [[String(b.id), b.name] as const] : []))),
    trainees: new Map(
      jp.characters.flatMap((b) => b.featured.flatMap((f) => (f.id != null ? [[f.id, f] as const] : [])))
    ),
    events: new Map(
      pairs.flatMap((p) => {
        const name = eventNames.get(p.jp);
        return name ? [[p.gl, name] as const] : [];
      })
    ),
  };
}

// The card page reads them on every visit: the last ones built are reused for a minute (an entry's status, live or
// ended, is worked out when it's built, so they can't be kept for the whole session).
let lastEntries: { key: string; entries: Promise<Entry[]> } | null = null;
export function loadEntries(server: Server, language?: Language): Promise<Entry[]> {
  const key = `${server}/${JSON.stringify(language ?? null)}/${Math.floor(Date.now() / 60_000)}`;
  if (lastEntries?.key !== key)
    lastEntries = {
      key,
      entries: loadFiles(server).then(([banners, events]) => toEntries(server, banners, events, { language })),
    };
  return lastEntries.entries;
}

// The calendar draws from `entries`; `others()` loads what needs the other server's files (large, and needed only
// by the marks and the sheet's link to the other server), after it's drawn. `counterparts`: by entry id.
type Others = { marks: Mark[]; counterparts: Map<string, Counterpart> };
export async function loadTimeline(
  server: Server,
  options: Options = {}
): Promise<{ entries: Entry[]; others: () => Promise<Others> }> {
  const [banners, events] = await loadFiles(server);
  return {
    entries: await toEntries(server, banners, events, options),
    others: async () => {
      const [marks, ids] = await Promise.all([MARKS[server]?.(banners) ?? [], COUNTERPARTS[server](banners, events)]);
      const counterparts = new Map([...ids].map(([own, id]) => [own, { server: OTHER[server], id }]));
      return { marks, counterparts };
    },
  };
}
