import type { Banner, BannerId } from '../../shared/schemas/banner.ts';
import type { CardsFile } from '../../shared/schemas/card.ts';
import { type DatedMoment, type Server, dated } from '../../shared/schemas/common.ts';
import type {
  EventItem,
  EventKind,
  FreeScout,
  GameEvent,
  Phase,
  PredictedEvent,
  Race,
} from '../../shared/schemas/event.ts';
import { type ArtBanner, type ArtBannerFile, type ArtItem, cardIcon } from '../lib/gametora.ts';
import { DAY } from '../lib/dates.ts';

export type { ArtBanner, ArtBannerFile, ArtItem };

export type EntryGroup = 'characters' | 'cards' | 'event';
type EntryKind = 'characters' | 'cards' | EventKind;
export type EntryStatus = 'confirmed' | 'predicted' | 'ended' | 'live';
type Tone = 'kind-characters' | `type-${string}` | `kind-${EventKind}`;
export type Art = { src: string | undefined; official: boolean };
type Prediction = {
  from: { start: string | undefined; end: string | null };
  margin: number | undefined;
  confirmed: boolean;
};
type NewsLink = { url: string; site: string };
type Relation = {
  type: 'rerunOf' | 'reheld' | 'partOf';
  target: string | null;
  start: string;
  end: string | null;
};
// A JP banner a Global one runs as part of its scout (banners' `merges`): its id on JP's calendar, JP's dates, and
// its main card and type colour as its own bar would show them.
type Merged = Pick<Entry, 'main' | 'tone' | 'start' | 'end'> & { jp: BannerId };
// A free scout window: on a campaign, its banner's entry; on a banner, its campaign's (null: none on the calendar);
// single or 10x, the free scouts in it.
type ScoutRow = Pick<FreeScout, 'scout' | 'start' | 'end' | 'size' | 'scouts'> & { target: string | null };
export type Featured = {
  key: string | number;
  id: number | null;
  name: string;
  title: string | null;
  icon: string | null;
  card: boolean;
  isNew: boolean;
  stars: number | null;
  copies: number | null;
};
export type Counterpart = { server: Server; id: number | string };

export type Entry = {
  key: string;
  id: BannerId | string;
  group: EntryGroup;
  kind: EntryKind;
  // A banner takes its main card's type colour.
  tone: Tone;
  name: string | null;
  main: { name: string; others: number } | null;
  start: string;
  end: string | null;
  openEnded: boolean;
  // Only a prediction: an announced event's end its news doesn't give yet (the bar fades out there).
  endPredicted: boolean;
  status: EntryStatus;
  art: Art | null;
  paid: boolean;
  prediction: Prediction | null;
  news: NewsLink | null;
  // the same banner or event on the other server (filled by the Timeline page from loadTimeline()'s `others`), or null
  counterpart: Counterpart | null;
  relations: Relation[];
  merges: Merged[];
  parent: string | null;
  parts: string[];
  note: string | null;
  // `card`: a support card (ranked); `stars`: a trainee's rarity.
  featured: Featured[];
  items: EventItem[];
  phases: Phase[];
  races: Race[];
  titles: string[];
  // A banner's free pulls (banners' `free_pulls`), an event's free scout windows.
  freePulls: number | null;
  scouts: ScoutRow[];
  // Set by translateEntries() (src/timeline/translate.ts): the names shown that are UmaTL's fan translations, the
  // Japanese ones they replaced (the search still finds them), and an event left with a Japanese name in English.
  fan: Set<string>;
  originals: string[];
  untranslated: boolean;
};

const untranslated = (): Pick<Entry, 'fan' | 'originals' | 'untranslated'> => ({
  fan: new Set(),
  originals: [],
  untranslated: false,
});

type StatusDates = Pick<Banner, 'start' | 'end' | 'predicted'>;

// A predicted start stays predicted; a known one is confirmed until it starts, then live or ended by the dates.
export function bannerStatus(banner: StatusDates, now: number = Date.now()): EntryStatus {
  if (banner.start.status === 'predicted' || (banner.predicted && banner.start.status !== 'confirmed'))
    return 'predicted';
  if (now < Date.parse(banner.start.date)) return 'confirmed';
  if (banner.end && now > Date.parse(banner.end.date)) return 'ended';
  return 'live';
}

const endPredicted = (x: Pick<Banner, 'start' | 'end'>): boolean =>
  x.end?.status === 'predicted' && x.start.status !== 'predicted';

const isPredicted = (x: Banner | GameEvent): x is Banner | PredictedEvent => 'predicted' in x && Boolean(x.predicted);

// ± days: half the start's lo–hi range.
const margin = ({ lo, hi }: DatedMoment): number | undefined =>
  lo && hi ? Math.round((Date.parse(hi) - Date.parse(lo)) / DAY / 2) : undefined;
const prediction = (x: Banner | GameEvent): Prediction | null =>
  isPredicted(x)
    ? {
        from: { start: x.jp_start, end: x.jp_end ?? null },
        margin: margin(x.start) ?? 0,
        confirmed: x.start.status === 'confirmed',
      }
    : null;
const news = (x: { news_url?: string | null }): NewsLink | null =>
  x.news_url ? { url: x.news_url, site: new URL(x.news_url).hostname.replace(/^www\./, '') } : null;

// An item without an id matches by title and name.
const isMain = (banner: ArtBanner, item: ArtBanner['featured'][number]): boolean =>
  banner.main != null &&
  (item.id != null ? item.id === banner.main.id : item.title === banner.main.title && item.name === banner.main.name);

function bannerEntry(
  banner: ArtBanner,
  group: 'characters' | 'cards',
  byId: Map<BannerId, ArtBanner>,
  now: number
): Entry {
  const key = (id: BannerId) => `${group}:${id}`;
  const relation = (type: Relation['type'], other: ArtBanner | false | undefined): Relation | false | undefined =>
    other && { type, target: key(other.id), start: other.start.date, end: other.end?.date ?? null };
  return {
    key: key(banner.id),
    id: banner.id,
    group,
    kind: group,
    tone: group === 'cards' ? `type-${banner.main?.type ?? 'none'}` : 'kind-characters',
    name: banner.name ?? null,
    main: banner.main ? { name: banner.main.name, others: banner.featured.length - 1 } : null,
    start: banner.start.date,
    end: banner.end?.date ?? null,
    openEnded: !banner.end,
    endPredicted: endPredicted(banner),
    status: bannerStatus(banner, now),
    art: { src: banner.image, official: !!banner.officialArt },
    paid: !!banner.paid,
    prediction: prediction(banner),
    news: news(banner),
    // A re-run and its original (JP: a scout re-held after an issue) point to each other; a re-run not on the
    // calendar keeps its dates (no target).
    counterpart: null,
    relations: [
      relation('rerunOf', banner.rerunOf != null && byId.get(banner.rerunOf)),
      banner.rerun && {
        type: 'reheld' as const,
        target: byId.has(banner.rerun.id) ? key(banner.rerun.id) : null,
        start: banner.rerun.start.date,
        end: banner.rerun.end?.date ?? null,
      },
    ].filter((r): r is Relation => Boolean(r)),
    merges: (banner.merges ?? []).map((m): Merged => {
      const main = banner.featured.find((f) => f.id === m.items[0]);
      return {
        jp: m.id,
        start: m.start,
        end: m.end,
        main: main ? { name: main.name, others: m.items.length - 1 } : null,
        tone: group === 'cards' ? `type-${main?.type ?? 'none'}` : 'kind-characters',
      };
    }),
    parent: null,
    parts: [],
    note: banner.note ?? null,
    // The card the banner is named after first; the rest as the banner lists them (a stable sort).
    featured: banner.featured
      .toSorted((a, b) => Number(isMain(banner, b)) - Number(isMain(banner, a)))
      .map(
        (item): Featured => ({
          key: item.id ?? `${item.title}|${item.name}`,
          id: item.id,
          name: item.name ?? `#${item.id}`,
          title: item.title ?? null,
          icon: item.icon ?? null,
          card: group === 'cards',
          isNew: !!item.new,
          stars: group === 'characters' ? item.rarity : null,
          copies: null,
        })
      ),
    items: [],
    phases: [],
    races: [],
    titles: [],
    freePulls: banner.free_pulls ?? null,
    scouts: [],
    ...untranslated(),
  };
}

export function bannerEntries(
  file: Pick<ArtBannerFile, 'characters' | 'cards'>,
  { now = Date.now() }: { now?: number } = {}
): Entry[] {
  return (['cards', 'characters'] as const).flatMap((group) => {
    const byId = new Map(file[group].map((b) => [b.id, b] as const));
    return file[group].map((banner) => bannerEntry(banner, group, byId, now));
  });
}

export function eventEntries(
  events: GameEvent[],
  { cards, now = Date.now() }: { cards?: CardsFile; now?: number } = {}
): Entry[] {
  const key = (id: string) => `event:${id}`;
  const byId = new Map(events.map((e) => [e.id, e] as const));
  const parts = Map.groupBy(
    events.filter((e) => e.parent && e.start),
    (e) => e.parent
  );
  for (const list of parts.values()) list.sort((a, b) => a.start.date.localeCompare(b.start.date));
  return events.map((event): Entry => {
    const parent = event.parent && byId.get(event.parent);
    return {
      key: key(event.id),
      id: event.id,
      group: 'event',
      kind: event.kind,
      tone: `kind-${event.kind}`,
      name: event.name ?? null,
      main: null,
      start: event.start.date,
      end: event.end?.date ?? null,
      openEnded: false,
      endPredicted: endPredicted(event),
      // A one-day event (no end) runs the whole day.
      status: bannerStatus(
        { ...event, end: event.end ?? dated(new Date(Date.parse(event.start.date) + DAY).toISOString(), 'news') },
        now
      ),
      art: event.image ? { src: event.image, official: true } : null,
      paid: false,
      prediction: prediction(event),
      news: news(event),
      counterpart: null,
      relations: parent
        ? [{ type: 'partOf' as const, target: key(parent.id), start: parent.start.date, end: parent.end?.date ?? null }]
        : [],
      merges: [],
      parent: parent ? key(parent.id) : null,
      parts: (parts.get(event.id) ?? []).map((part) => key(part.id)),
      note: null,
      featured: event.cards.map(
        (card): Featured => ({
          key: `${card.title}|${card.name}`,
          id: card.id ?? null,
          // A predicted event's cards are JP's: Global's English name where the card data has one.
          name: (isPredicted(event) && cards?.[card.id]?.name.en) || card.name,
          title: card.title ? `[${card.title}]` : null,
          icon: card.id != null ? cardIcon(card.id, cards) : null,
          card: true,
          isNew: false,
          stars: null,
          copies: card.copies ?? null,
        })
      ),
      items: event.items,
      phases: event.phases ?? [],
      races: event.races ?? [],
      titles: event.titles,
      freePulls: null,
      scouts: (event.scouts ?? []).map(({ scout, type, banner, start, end, size, scouts }) => ({
        scout,
        start,
        end,
        size,
        scouts,
        target: banner != null && type ? `${type === 'support' ? 'cards' : 'characters'}:${banner}` : null,
      })),
      ...untranslated(),
    };
  });
}

// Banners get the free scout windows on them, each pointing to its campaign (a window two posts list, a celebration's
// part and the campaign's own post, once).
export function linkFreeScouts(entries: Entry[]): Entry[] {
  const onBanner = new Map<string, Map<string, ScoutRow>>();
  for (const e of entries)
    for (const row of e.scouts) {
      if (!row.target) continue;
      const rows = onBanner.get(row.target) ?? new Map<string, ScoutRow>();
      const window = `${row.start} ${row.end} ${row.size}`;
      if (!rows.has(window)) rows.set(window, { ...row, target: e.key });
      onBanner.set(row.target, rows);
    }
  return entries.map((e) => {
    const rows = e.group !== 'event' && onBanner.get(e.key);
    return rows ? { ...e, scouts: [...rows.values()].sort((a, b) => a.start.localeCompare(b.start)) } : e;
  });
}
