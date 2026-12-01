import { describe, it, expect } from 'vitest';
import { applyNews, englishNames } from '../../../../scripts/lib/banners/global.ts';
import type { BannerPost } from '../../../../scripts/lib/banners/posts.ts';
import type { BannerFile, BannerItem } from '../../../../shared/schemas/banner.ts';
import type { CardsFile, GlobalCardsFile } from '../../../../shared/schemas/card.ts';
import { at, fixture, present } from '../../../helpers.ts';

const item = (
  id: number,
  char_id: number,
  name: string,
  title: string,
  rarity: number,
  extra: Partial<BannerItem> = {}
): BannerItem => ({
  id,
  char_id,
  name,
  title,
  rarity,
  rate: 7500,
  new: true,
  ...extra,
});

// JP's banners (Japanese names), as GameTora has them.
const JP = fixture<BannerFile>({
  characters: [
    {
      id: 30134,
      image: 'jp-30134.png',
      start: at('2022-12-12T03:00:00.000Z', 'gametora'),
      end: at('2022-12-20T02:59:59.000Z', 'gametora'),
      featured: [item(104701, 1047, 'ゼンノロブロイ', '[英雄譚]', 3)],
    },
  ],
  cards: [
    {
      id: 30135,
      image: 'jp-30135.png',
      start: at('2022-12-12T03:00:00.000Z', 'gametora'),
      end: at('2022-12-20T02:59:59.000Z', 'gametora'),
      featured: [
        item(30072, 1024, 'マヤノトップガン', '[フォーメーション：PARTY]', 3, { type: 'speed' }),
        item(30126, 1068, 'ヤマニンゼファー', '[JP title]', 3, { type: 'friend', rate: 5000 }),
      ],
    },
  ],
});

// Seeded from GameTora: Mayano's card is already out; Yamanin Zephyr's isn't.
const SEEDED = fixture<BannerFile>({
  source: { site: 'gametora' },
  characters: [],
  cards: [
    {
      id: 30001,
      image: 'old.png',
      start: at('2026-01-04T22:00:00.000Z', 'gametora'),
      end: at('2026-01-12T21:59:59.000Z', 'gametora'),
      main: null,
      featured: [item(30072, 1024, 'Mayano Top Gun', '[Party Formation]', 3, { type: 'speed' })],
    },
  ],
});
const CARDS: GlobalCardsFile = { 30072: { title_en: '[Party Formation]', release_gl: at('2026-01-05', 'gametora') } };
const CARD_DATA = fixture<CardsFile>({
  30126: { charId: 1068, type: 'friend', name: { en: 'Yamanin Zephyr', jp: 'ヤマニンゼファー' } },
});

const post = (id: number, posted: string, start: string, extra: Partial<BannerPost> = {}): BannerPost => ({
  id,
  url: `https://umamusume.com/news/${id}/`,
  posted,
  paid: false,
  banners: [
    {
      gachaId: 30134,
      type: 'character',
      start,
      end: '2026-10-15T21:59:00.000Z',
      image: 'official-30134.png',
      featured: [{ stars: 3, title: 'Heroic Author', name: 'Zenno Rob Roy' }],
    },
    {
      gachaId: 30135,
      type: 'support',
      start,
      end: '2026-10-15T21:59:00.000Z',
      image: 'official-30135.png',
      featured: [
        { rarity: 'SSR', title: 'Party Formation', name: 'Mayano Top Gun' },
        { rarity: 'SSR', title: 'Calm Breeze', name: 'Yamanin Zephyr' },
      ],
    },
  ],
  ...extra,
});

const apply = (posts: BannerPost[], global: BannerFile = SEEDED, cards: GlobalCardsFile = CARDS) =>
  applyNews({ posts, global, cards, jp: JP, names: englishNames(global, CARD_DATA), cardData: CARD_DATA });

describe('applyNews', () => {
  const result = apply([post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z')]);
  const cardBanner = present(
    result.global.cards.find((b) => b.id === 30135),
    'card banner'
  );

  it("makes Global banners from JP's of the same id, with the post's dates, art and English names", () => {
    expect(cardBanner).toMatchObject({
      image: 'official-30135.png',
      start: at('2026-10-07T22:00:00.000Z'),
      end: at('2026-10-15T21:59:59.000Z'),
      news_url: 'https://umamusume.com/news/1089/',
    });
    expect(cardBanner.featured.map((i) => [i.id, i.name, i.title, i.new])).toEqual([
      [30072, 'Mayano Top Gun', '[Party Formation]', false],
      [30126, 'Yamanin Zephyr', '[Calm Breeze]', true],
    ]);
    expect(present(cardBanner.main, 'main').id).toBe(30072); // same rarity, higher rate
    // Zenno Rob Roy has no English name anywhere yet: the post's only trainee pairs with the only item.
    expect(result.global.characters[0].featured[0]).toMatchObject({ name: 'Zenno Rob Roy', title: '[Heroic Author]' });
  });

  it("records the cards' Global releases, leaving the seeded ones alone", () => {
    expect(result.cards).toEqual({
      30072: CARDS[30072],
      30126: {
        title_en: '[Calm Breeze]',
        name_en: 'Yamanin Zephyr',
        release_gl: at('2026-10-07'),
        news_url: 'https://umamusume.com/news/1089/',
      },
    });
    // (A copy: what an earlier run took from the posts is taken again.)
    expect(result.global.cards.at(-1)).toEqual(SEEDED.cards[0]);
  });

  it('is idempotent, and a later post about the same banner wins', () => {
    const again = apply([post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z')], result.global, result.cards);
    expect(again.global).toEqual(result.global);
    expect(again.cards).toEqual(result.cards);

    const moved = apply(
      [
        post(1088, '2026-10-06T22:00:00Z', '2026-10-07T22:00:00.000Z'),
        post(1090, '2026-10-08T22:00:00Z', '2026-10-08T22:00:00.000Z'),
      ],
      result.global,
      result.cards
    );
    expect(
      present(
        moved.global.cards.find((b) => b.id === 30135),
        'banner'
      ).start.date
    ).toBe('2026-10-08T22:00:00.000Z');
    expect(moved.cards[30126].release_gl.date).toBe('2026-10-08');
  });

  it("keeps a seeded banner's dates and items, adding its post and official art, and skips ids JP doesn't have", () => {
    const seededToo = { ...SEEDED, cards: [{ ...SEEDED.cards[0], id: 30135 }] };
    const r = apply([post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z')], seededToo);
    expect(r.global.cards).toEqual([
      { ...seededToo.cards[0], news_url: 'https://umamusume.com/news/1089/', news_image: 'official-30135.png' },
    ]);
    // Only the trainee banner is made from the post: the card banner was already there.
    expect(r.banners.map((b) => b.banner.id)).toEqual([30134]);
    // Idempotent: run again over its own output, the same.
    expect(apply([post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z')], r.global).global).toEqual(r.global);

    const unknown = post(1091, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z', {
      banners: [
        { gachaId: 99999, type: 'support', start: '2026-10-07T22:00:00.000Z', end: null, image: 'x.png', featured: [] },
      ],
    });
    expect(apply([unknown]).skipped).toEqual([
      { id: 99999, post: 'https://umamusume.com/news/1091/', reason: 'no JP banner has this id' },
    ]);
  });

  it('leaves out paid scouts, and banners whose type JP disagrees with', () => {
    const paid = apply([post(897, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z', { paid: true })]);
    expect(paid.banners).toEqual([]);

    const swapped = post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z');
    swapped.banners[0].type = 'support';
    const r = apply([swapped]);
    expect(r.banners.map((b) => b.banner.id)).toEqual([30135]);
    expect(r.skipped).toEqual([
      {
        id: 30134,
        post: 'https://umamusume.com/news/1089/',
        reason: 'the post lists it as a support banner, JP as a character one',
      },
    ]);
  });
});

describe('a post running two JP banners as one scout', () => {
  // JP's 30140 and 30141; Global's post for 30140 lists 30141's SSR and an R card too.
  const jp = fixture<BannerFile>({
    characters: [],
    cards: [
      {
        id: 30140,
        start: at('2023-01-01T03:00:00.000Z', 'gametora'),
        end: at('2023-01-10T02:59:59.000Z', 'gametora'),
        featured: [item(30200, 1001, 'JP一', '[JP title one]', 3, { type: 'speed' })],
      },
      {
        id: 30141,
        start: at('2023-01-10T03:00:00.000Z', 'gametora'),
        end: at('2023-01-20T02:59:59.000Z', 'gametora'),
        featured: [item(30201, 9001, 'JP群', '[JP title two]', 3, { type: 'group' })],
      },
    ],
  });
  const cardData = fixture<CardsFile>({
    30200: { id: 30200, charId: 1001, rarity: 'SSR', type: 'speed', name: { en: 'Alpha' }, title: { en: '[Morning]' } },
    30201: { id: 30201, charId: 9001, rarity: 'SSR', type: 'group', name: { en: 'Group A' }, title: { en: '[Glory]' } },
    10100: {
      id: 10100,
      charId: 1001,
      rarity: 'R',
      type: 'speed',
      name: { en: 'Alpha' },
      title: { en: '[Tracen Academy]' },
    },
  });
  const merged = post(1100, '2026-12-01T22:00:00Z', '2026-12-01T22:00:00.000Z', {
    banners: [
      {
        gachaId: 30140,
        type: 'support',
        start: '2026-12-01T22:00:00.000Z',
        end: '2026-12-25T21:59:00.000Z',
        image: 'official-30140.png',
        featured: [
          { rarity: 'SSR', title: 'Glory', name: 'Group B' }, // Global's own group name
          { rarity: 'SSR', title: 'Morning', name: 'Alpha' },
          { rarity: 'R', title: 'Tracen Academy', name: 'Alpha' },
        ],
      },
    ],
  });
  const r = applyNews({
    posts: [merged],
    global: SEEDED,
    cards: CARDS,
    jp,
    names: englishNames(SEEDED, cardData),
    cardData,
  });
  const banner = present(
    r.global.cards.find((b) => b.id === 30140),
    'banner'
  );

  it('takes every card the post lists, in its order, R as from_news, and names the JP banners it runs', () => {
    expect(banner.featured.map((i) => [i.id, i.name, i.title, i.from_news])).toEqual([
      [30201, 'Group B', '[Glory]', undefined],
      [30200, 'Alpha', '[Morning]', undefined],
      [10100, 'Alpha', '[Tracen Academy]', true],
    ]);
    expect(banner.merges).toEqual([
      { id: 30140, start: '2023-01-01T03:00:00.000Z', end: '2023-01-10T02:59:59.000Z', items: [30200] },
      { id: 30141, start: '2023-01-10T03:00:00.000Z', end: '2023-01-20T02:59:59.000Z', items: [30201] },
    ]);
    expect(Object.keys(r.cards)).toEqual(expect.arrayContaining(['10100', '30200', '30201']));
    expect(r.banners[0].unmatched).toEqual([]);
  });
});

describe('a post running two JP trainee banners as one scout', () => {
  // JP's 30142 and 30144 (a week later); the post for 30142 lists 30144's debut too. "Beta" has no card: their English
  // name is GameTora's.
  const jp = fixture<BannerFile>({
    characters: [
      {
        id: 30142,
        start: at('2023-02-01T03:00:00.000Z', 'gametora'),
        end: at('2023-02-10T02:59:59.000Z', 'gametora'),
        featured: [item(100201, 1002, 'JP甲', '[JP outfit one]', 3)],
      },
      {
        id: 30144,
        start: at('2023-02-08T03:00:00.000Z', 'gametora'),
        end: at('2023-02-20T02:59:59.000Z', 'gametora'),
        featured: [item(100301, 1003, 'JP乙', '[JP outfit two]', 3)],
      },
      // the same character's older outfit: not the one the post means
      {
        id: 30100,
        start: at('2022-06-01T03:00:00.000Z', 'gametora'),
        end: at('2022-06-10T02:59:59.000Z', 'gametora'),
        featured: [item(100302, 1003, 'JP乙', '[JP old outfit]', 3)],
      },
    ],
    cards: [],
  });
  const names = englishNames(SEEDED, fixture<CardsFile>({}), [
    { id: 100201, char_id: 1002, name: 'JP甲', name_en: 'Alpha', title: '[JP outfit one]' },
    { id: 100301, char_id: 1003, name: 'JP乙', name_en: 'Beta', title: '[JP outfit two]' },
  ]);
  const merged = post(1101, '2026-12-01T22:00:00Z', '2026-12-01T22:00:00.000Z', {
    banners: [
      {
        gachaId: 30142,
        type: 'character',
        start: '2026-12-01T22:00:00.000Z',
        end: '2026-12-25T21:59:00.000Z',
        image: 'official-30142.png',
        featured: [
          { stars: 3, title: 'First Light', name: 'Alpha' },
          { stars: 3, title: 'Second Wind', name: 'Beta' },
        ],
      },
    ],
  });
  const r = applyNews({ posts: [merged], global: SEEDED, cards: CARDS, jp, names, cardData: fixture<CardsFile>({}) });
  const banner = present(
    r.global.characters.find((b) => b.id === 30142),
    'banner'
  );

  it("takes the named character's outfit that debuted on a later JP banner, and names that banner", () => {
    expect(banner.featured.map((i) => [i.id, i.name, i.title])).toEqual([
      [100201, 'Alpha', '[First Light]'],
      [100301, 'Beta', '[Second Wind]'],
    ]);
    expect(banner.merges?.map((m) => [m.id, m.items])).toEqual([
      [30142, [100201]],
      [30144, [100301]],
    ]);
    expect(r.banners[0].unmatched).toEqual([]);
  });
});

describe("a seeded banner's post listing R cards", () => {
  const cardData = fixture<CardsFile>({
    10100: {
      id: 10100,
      charId: 1015,
      rarity: 'R',
      type: 'speed',
      name: { en: 'Opera' },
      title: { en: '[Tracen Academy]' },
    },
  });
  const seededToo = { ...SEEDED, cards: [{ ...SEEDED.cards[0], id: 30135 }] };
  const withR = post(1089, '2026-10-07T22:00:00Z', '2026-10-07T22:00:00.000Z');
  withR.banners[1].featured.push({ rarity: 'R', title: 'Tracen Academy', name: 'Opera' });
  const run = (global: BannerFile) =>
    applyNews({ posts: [withR], global, cards: CARDS, jp: JP, names: englishNames(global, cardData), cardData });
  const r = run(seededToo);

  it('adds them to its items (from_news), keeping the rest, and again over its own output the same', () => {
    expect(r.global.cards[0].featured.map((i) => [i.id, i.from_news])).toEqual([
      [30072, undefined],
      [10100, true],
    ]);
    expect(run(r.global).global).toEqual(r.global);
  });
});
