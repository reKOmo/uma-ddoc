// Global's banners and card releases in data/ (committed). Seeded once from GameTora (2026-10), then kept up from the
// official news by pnpm update-global. News-made entries carry `news_url` and start as the news' (status `news`;
// seeded ones `gametora`). A seeded banner
// the news shows keeps its dates and items, and gets that post's `news_url` and official art (`news_image`).
// A scout post names banners by gacha id, which Global shares with JP: a news banner is JP's banner with that id
// (featured ids, rates) under Global's dates and art, with the English names and titles the post lists, plus the
// post's support cards JP's banner lacks when Global runs several JP banners as one scout (`merges`).

import { writeFileSync } from 'node:fs';
import type { Banner, BannerFile, BannerId, BannerItem } from '../../../shared/schemas/banner.ts';
import type { CardsFile, GlobalCardsFile } from '../../../shared/schemas/card.ts';
import { type Rarity, dated, toGametoraType } from '../../../shared/schemas/common.ts';
import { RARITY_CODES } from '../../../shared/joinCards.ts';
import type { GametoraTrainee } from '../../../shared/schemas/gametora.ts';
import {
  BANNER_KINDS,
  type Kind,
  type ScoutBanner,
  type ScoutPost,
  endOfMinute,
  newestPerBanner,
  pickMain,
  withoutNews,
  writeBannerFile,
} from './common.ts';
import { keepBannerFills } from '../fills.ts';
import { jsonEntries } from '../json.ts';
import { newestBannersFirst } from '../order.ts';
import { dataFile } from '../paths.ts';
import { cardKey, norm } from '../news/text.ts';
import type { Featured } from './posts.ts';

export type CardRecords = GlobalCardsFile;
// char_id → English name (englishNames()).
type NameMap = Map<number | null, string>;

// A post's banner as it's applied: its start is known.
type Announced = ScoutBanner & { start: string };

export type NewsBanner = { banner: Banner; kind: Kind; post: string; unmatched: string[] };
export type NewsSkip = { id: number; post: string; reason: string };
export type NewsResult = { global: BannerFile; cards: CardRecords; banners: NewsBanner[]; skipped: NewsSkip[] };

const isoMs = (iso: string) => new Date(iso).toISOString();

// Pairs a JP banner's items with the post's English list ({ name, title, rarity|stars }): by character name and
// rarity (a character's SSR and R card can share a banner; `names`: char_id → English name), then, if one item and
// one entry are left, with each other (the post lists each banner's items under its own art). Entry null when
// unmatched; `left`: the post's entries no item took.
function pairEnglish(items: BannerItem[], entries: Featured[], names: NameMap) {
  const left = [...entries];
  const pairs = items.map((item) => {
    const name = names.get(item.char_id);
    const i = left.findIndex((e) => name && norm(e.name) === norm(name) && rarityOf(e) === item.rarity);
    return { item, entry: i >= 0 ? left.splice(i, 1)[0] : null };
  });
  const unpaired = pairs.filter((p) => !p.entry);
  if (unpaired.length === 1 && left.length === 1) unpaired[0].entry = left.splice(0, 1)[0];
  return { pairs, left };
}

// Seeded banners, without what an earlier run took from the posts (taken again below).
// (the R cards its post adds too: `from_news`)
const seeded = (list: Banner[]): Banner[] =>
  list
    .filter((b) => b.start.status !== 'news')
    .map((b) => ({ ...withoutNews(b), featured: b.featured.filter((f) => !f.from_news) }));

const rarityOf = (entry: Featured): number => ('stars' in entry ? entry.stars : RARITY_CODES[entry.rarity as Rarity]);

// The support cards a post lists beyond its JP banner's (Global runs several JP banners as one scout): our cards by
// English title and rarity (a group card's name is Global's own: "Progenitors and Guides", GameTora's "Ancestors &
// Guides"), by name too when two share them. R cards as `from_news`, as JP's posts list them. `merged`: the other JP
// banners their SR / SSR cards debuted on.
function extraCards(entries: Featured[], jpBanner: Banner, jpCards: Banner[], cardData: CardsFile) {
  const found = entries.map((entry) => {
    const rarity = rarityOf(entry);
    const same = Object.values(cardData).filter(
      (c) => RARITY_CODES[c.rarity] === rarity && norm(c.title.en) === norm(entry.title)
    );
    const card =
      same.length > 1 ? same.find((c) => cardKey(c.title.en, c.name.en) === cardKey(entry.title, entry.name)) : same[0];
    return { entry, card, rarity };
  });
  const ids = new Set(found.flatMap(({ card, rarity }) => (card && rarity > RARITY_CODES.R ? [card.id] : [])));
  return {
    merged: jpCards.filter((b) => b.id !== jpBanner.id && b.featured.some((f) => f.new && ids.has(f.id ?? -1))),
    items: found.flatMap(({ entry, card, rarity }): BannerItem[] =>
      card
        ? [
            {
              id: card.id,
              char_id: card.charId ?? null,
              name: entry.name,
              title: `[${entry.title}]`,
              rarity,
              type: toGametoraType(card.type),
              rate: null,
              new: true,
              ...(rarity === RARITY_CODES.R && { from_news: true }),
            },
          ]
        : []
    ),
    unresolved: found.filter((f) => !f.card).map(({ entry }) => `[${entry.title}] ${entry.name}`),
  };
}

// The trainees a post lists beyond its JP banner's, and the JP banners they come from: the outfit of the character it
// names (English name: `names`) with its stars that debuted on JP's earliest trainee banner from this one's start on.
// Not by title: Global's title for an outfit it hasn't run yet is known nowhere (GameTora's are its own translations).
function extraTrainees(entries: Featured[], jpBanner: Banner, jpTrainees: Banner[], names: NameMap) {
  const later = jpTrainees
    .filter((b) => b.id !== jpBanner.id && b.start.date >= jpBanner.start.date)
    .toSorted((x, y) => x.start.date.localeCompare(y.start.date));
  const found = entries.map((entry) => {
    const chars = new Set([...names].filter(([, name]) => norm(name) === norm(entry.name)).map(([char]) => char));
    const debut = (f: BannerItem) => f.new && chars.has(f.char_id) && f.rarity === rarityOf(entry);
    const from = later.find((b) => b.featured.some(debut));
    const item = from?.featured.find(debut);
    return { entry, from, item };
  });
  return {
    items: found.flatMap(({ entry, item }): BannerItem[] =>
      item ? [{ ...item, name: entry.name, title: `[${entry.title}]`, rate: null, new: true }] : []
    ),
    merged: [...new Set(found.flatMap(({ from }) => (from ? [from] : [])))],
    unresolved: found.filter((f) => !f.item).map(({ entry }) => `[${entry.title}] ${entry.name}`),
  };
}

// A news banner made from JP's banner with the same id, or the reason it can't be.
function makeFromNews(
  id: number,
  post: ScoutPost,
  a: Announced,
  jpBanners: Map<BannerId, { kind: Kind; banner: Banner }>,
  names: NameMap,
  cardData: CardsFile
): NewsBanner | NewsSkip {
  const source = jpBanners.get(id);
  if (!source) return { id, post: post.url, reason: 'no JP banner has this id' };
  const { kind, banner: jpBanner } = source;
  const type = kind === 'cards' ? 'support' : 'character';
  if (a.type && a.type !== type)
    return { id, post: post.url, reason: `the post lists it as a ${a.type} banner, JP as a ${type} one` };
  const { pairs, left } = pairEnglish(jpBanner.featured, a.featured, names);
  const ofKind = [...jpBanners.values()].filter((b) => b.kind === kind).map((b) => b.banner);
  const extra =
    kind === 'cards' ? extraCards(left, jpBanner, ofKind, cardData) : extraTrainees(left, jpBanner, ofKind, names);
  // In the post's order (by rarity, as Global lists them); an item the post doesn't name last.
  const order = (item: BannerItem) => {
    const i = a.featured.findIndex((e) => `[${e.title}]` === item.title && e.name === item.name);
    return i < 0 ? a.featured.length : i;
  };
  const featured = [
    ...pairs.map(({ item, entry }) => ({
      ...item,
      name: entry?.name ?? names.get(item.char_id) ?? item.name,
      title: entry ? `[${entry.title}]` : item.title,
    })),
    ...extra.items,
  ].toSorted((x, y) => order(x) - order(y));
  const merged = extra.merged;
  const lengthMs = Date.parse(jpBanner.end?.date ?? '') - Date.parse(jpBanner.start.date);
  const image = a.image ?? jpBanner.image;
  const banner: Banner = {
    id,
    ...(image && { image }),
    start: dated(isoMs(a.start), 'news'),
    // Without an end in the post: as long as JP's.
    end: a.end
      ? dated(endOfMinute(isoMs(a.end)), 'news')
      : dated(new Date(Date.parse(a.start) + lengthMs).toISOString(), 'predicted'),
    main: null,
    featured,
    news_url: post.url,
    ...(merged.length && {
      merges: [jpBanner, ...merged].map((b) => {
        const main = pickMain(b.featured);
        const items = [main, ...b.featured.filter((f) => f !== main)].flatMap((f) => (f?.id != null ? [f.id] : []));
        return { id: b.id, start: b.start.date, end: b.end?.date ?? null, items };
      }),
    }),
  };
  return {
    banner,
    kind,
    post: post.url,
    unmatched: [
      ...pairs.filter((p) => !p.entry).map((p) => `${p.item.title ?? ''} ${p.item.name ?? p.item.id}`.trim()),
      ...extra.unresolved.map((e) => `${e} (the post's, not JP's)`),
    ],
  };
}

// The card releases without the news' ones (rebuilt from the news-made banners by markNew()).
const withoutNewsCards = (cards: CardRecords): CardRecords =>
  Object.fromEntries(Object.entries(cards).filter(([, c]) => !c.news_url));

// Sets each made banner's items' `new` (a card not out yet, or an outfit not shown yet) and its `main`, adds the
// card releases it shows to `nextCards`, and pushes it into `kinds`. Oldest first.
function markNew(made: NewsBanner[], kinds: Record<Kind, Banner[]>, nextCards: CardRecords): void {
  const firstOutfit = new Map<BannerItem['id'], string>();
  for (const b of kinds.characters) for (const item of b.featured) firstOutfit.set(item.id, b.start.date);
  made.sort(
    (x, y) => x.banner.start.date.localeCompare(y.banner.start.date) || Number(x.banner.id) - Number(y.banner.id)
  );
  for (const { banner, kind } of made) {
    const day = banner.start.date.slice(0, 10);
    for (const item of banner.featured) {
      if (kind === 'cards') {
        const key = String(item.id);
        const known = nextCards[key]?.release_gl.date;
        item.new = !known || known >= day;
        if (!known)
          nextCards[key] = {
            title_en: item.title ?? null,
            name_en: item.name,
            release_gl: dated(day, 'news'),
            news_url: banner.news_url,
          };
      } else {
        const first = firstOutfit.get(item.id);
        item.new = !first || first >= banner.start.date;
        if (!first) firstOutfit.set(item.id, banner.start.date);
      }
    }
    banner.main = pickMain(banner.featured);
    kinds[kind].push(banner);
  }
}

// Rebuilds the news-made banners and card releases from every post (oldest first; a later post about the same banner
// wins), on top of the seeded ones. Pure. Paid scouts are left out, like JP's "special" banners.
export function applyNews({
  posts,
  global,
  cards,
  jp,
  names,
  cardData,
}: {
  posts: ScoutPost[];
  global: BannerFile;
  cards: CardRecords;
  jp: Pick<BannerFile, 'characters' | 'cards'>;
  names: NameMap;
  // generated/cards.json: the post's cards beyond its JP banner's
  cardData: CardsFile;
}): NewsResult {
  const kinds: Record<Kind, Banner[]> = {
    characters: seeded(global.characters),
    cards: seeded(global.cards),
  };
  const seededById = new Map<BannerId, Banner>(
    [...kinds.characters, ...kinds.cards].map((b): [BannerId, Banner] => [b.id, b])
  );
  const jpBanners = new Map<BannerId, { kind: Kind; banner: Banner }>();
  for (const kind of BANNER_KINDS) for (const b of jp[kind]) jpBanners.set(b.id, { kind, banner: b });

  const made: NewsBanner[] = [];
  const skipped: NewsSkip[] = [];
  // (paid scouts left out)
  const newest = newestPerBanner(
    posts.filter((post) => !post.paid),
    (b): Announced | null => (b.start ? { ...b, start: b.start } : null)
  );
  for (const [id, { post, b: announced }] of newest) {
    // A seeded banner the news shows: its post and official art; its dates and items stay, and the R cards the post
    // lists are added (GameTora's banners leave them out; `from_news`, as on JP's).
    const seededBanner = seededById.get(id);
    if (seededBanner) {
      seededBanner.news_url = post.url;
      if (announced.image) seededBanner.news_image = announced.image;
      if (kinds.cards.includes(seededBanner)) {
        const day = seededBanner.start.date.slice(0, 10);
        const rs = announced.featured.filter((e) => rarityOf(e) === RARITY_CODES.R);
        for (const item of extraCards(rs, seededBanner, [], cardData).items)
          if (!seededBanner.featured.some((f) => f.id === item.id))
            seededBanner.featured.push({ ...item, new: (cards[String(item.id)]?.release_gl.date ?? day) >= day });
      }
      continue;
    }
    const result = makeFromNews(id, post, announced, jpBanners, names, cardData);
    if ('reason' in result) skipped.push(result);
    else made.push(result);
  }

  const nextCards = withoutNewsCards(cards);
  markNew(made, kinds, nextCards);
  return {
    global: {
      ...global,
      characters: keepBannerFills(kinds.characters.sort(newestBannersFirst), global.characters),
      cards: keepBannerFills(kinds.cards.sort(newestBannersFirst), global.cards),
    },
    cards: Object.fromEntries(Object.entries(nextCards).sort(([a], [b]) => Number(a) - Number(b))),
    banners: made,
    skipped,
  };
}

// char_id → English name, from our cards (generated/cards.json; group cards are named after the group)
// and Global's banners; GameTora's trainee list for a character with neither yet (`trainees`, its `name_en`).
export function englishNames(global: BannerFile, cards: CardsFile, trainees: GametoraTrainee[] = []): NameMap {
  const names: NameMap = new Map();
  for (const t of trainees) if (t.name_en) names.set(t.char_id, t.name_en);
  for (const card of Object.values(cards)) {
    if (card.charId && card.name.en && card.type !== 'group') names.set(card.charId, card.name.en);
  }
  for (const b of [...global.characters, ...global.cards])
    for (const item of b.featured) if (item.char_id && item.name) names.set(item.char_id, item.name);
  return names;
}

// The banners and the card releases into data/ (cards first: buildCardFiles() reads them).
export const writeGlobalBanners = (global: BannerFile): void => writeBannerFile(dataFile('gl', 'banners'), global);
export const writeGlobalCards = (cards: CardRecords): void =>
  writeFileSync(dataFile('gl', 'cards'), `${jsonEntries(cards)}\n`);
