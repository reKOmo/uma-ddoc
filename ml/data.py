"""Loads cards and their release dates from generated/cards.json (`pnpm build-cards`): JP's from our
history of JP's cards (data/jp_cards.json: GameTora's, frozen, then the JP news' new cards), Global's from Global's own
record (data/global_cards.json, see scripts/lib/global.js).

Global releases JP's support cards in JP's order, so the unit of prediction is a
"batch": every card released in JP on the same day. Dates are days since the epoch.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
GENERATED = ROOT / 'generated'
DATA = ROOT / 'data'


FILLS = ('confirmed', 'predicted')


def plain(x, fills=True):
    """A file's dates as plain strings: every { date, status, … } (shared/schemas/common.ts' Dated) → its date, as ml/
    models on the dates alone (what it writes is dated again, dated()). fills=False leaves out the dates predict-gl
    filled in (confirmed / predicted: None, a phase without its start dropped), for what only Global's news says."""
    if isinstance(x, list):
        return [plain(v, fills) for v in x]
    if not isinstance(x, dict):
        return x
    if 'date' in x and 'status' in x:
        return x['date'] if fills or x['status'] not in FILLS else None
    out = {k: plain(v, fills) for k, v in x.items()}
    if out.get('phases'):
        out['phases'] = [p for p in out['phases'] if p['start']]
    return out


def read(path, fills=True):
    return plain(json.loads(path.read_text()), fills)


def dated(date, status, **more):
    """A date as the files have it (Dated): more = lo / hi (a predicted date's range), source (what confirmed it)."""
    return {'date': date, 'status': status, **{k: v for k, v in more.items() if v is not None}} if date else None


def day_range(day, margin):
    """A predicted date's lo / hi: its Global day ± the margin (days)."""
    m = round(float(margin))
    return {'lo': to_date(day - m), 'hi': to_date(day + m)}


def jp_banners():
    """JP's banners (data/jp_banners.json: GameTora's history + the JP news, `pnpm update-jp`) that Global could run:
    without paid scouts (`paid`, gacha ids 50000+) and our own re-run entries (string ids, "<id>-rerun")."""
    jp = read(DATA / 'jp_banners.json')
    regular = lambda b: not b.get('paid') and isinstance(b['id'], int)  # noqa: E731
    # as GameTora lists them: without the R cards the news adds to its banners (`from_news` items)
    gametora = lambda b: b if b.get('from_news') else {**b, 'featured': [f for f in b['featured'] if not f.get('from_news')]}  # noqa: E731
    return {**jp, **{kind: [gametora(b) for b in jp[kind] if regular(b)] for kind in ('characters', 'cards')}}


def to_days(dates):
    return (pd.to_datetime(pd.Series(dates)).astype('datetime64[s]').astype('int64') // 86400).to_numpy()


def to_date(days):
    return (pd.Timestamp(0) + pd.Timedelta(days=round(float(days)))).date().isoformat()


def is_promo(card):
    """A promo card (GameTora's `obtained`: collabs, campaigns, real-world tie-ins): Global isn't expected to get
    promo banners or cards, so they're never predicted (one that does come is in data/ from the news)."""
    return 'promo' in (card.get('source') or [])


def promo_ids():
    """Ids of the promo cards in generated/cards.json."""
    return {int(i) for i, card in read(GENERATED / 'cards.json').items() if is_promo(card)}


def merged_days():
    """{ card id: JP day } for the cards of a Global banner that runs other JP banners with its own (`merges`): they
    count from its own JP start (its JST date), not their own JP release. Global running 30151 and 30155 as one scout
    hasn't caught up to 30155's JP date."""
    glob = read(DATA / 'global_banners.json')
    days = {}
    for b in glob['characters'] + glob['cards']:
        if b.get('merges'):
            own = (pd.Timestamp(b['merges'][0]['start']) + pd.Timedelta(hours=9)).date().isoformat()
            days.update({f['id']: to_days([own])[0] for f in b['featured'] if f.get('id')})
    return days


def load_cards():
    """One row per JP-released card (generated/cards.json, `pnpm build-cards`): id, name, title, rarity,
    jp, gl (days; gl NaN if not on Global), status: 'released' | 'skipped' (older than Global's progress
    but never released) | 'upcoming' | 'promo' (not on Global, never predicted: is_promo())."""
    data = read(GENERATED / 'cards.json')
    rows = [
        {
            'id': card_id,
            'name': card['name']['en'] or card['name']['jp'],
            'title': card['title']['en'] or card['title']['jp'],
            'rarity': card['rarity'],
            'release_jp': card['release']['jp'],
            'release_gl': card['release']['gl'],
            'promo': is_promo(card),
        }
        for card_id, card in data.items()
        if card['release']['jp']
    ]
    cards = pd.DataFrame(rows)
    cards['jp'] = to_days(cards['release_jp'])
    merged = merged_days()
    cards['jp'] = [min(jp, merged.get(int(i), jp)) for i, jp in zip(cards['id'], cards['jp'])]
    cards['gl'] = np.where(cards['release_gl'].notna(), to_days(cards['release_gl'].fillna('1970-01-01')), np.nan)
    caught_up_to = cards.loc[cards['gl'].notna(), 'jp'].max()
    cards['status'] = np.where(
        cards['gl'].notna(),
        'released',
        np.where(cards['promo'], 'promo', np.where(cards['jp'] <= caught_up_to, 'skipped', 'upcoming')),
    )
    return cards.sort_values(['jp', 'id']).reset_index(drop=True)


def batches(cards):
    """Released cards grouped by JP date: jp, gl (the batch's earliest Global date), sorted by jp."""
    released = cards[cards['status'] == 'released']
    return released.groupby('jp', as_index=False)['gl'].min().sort_values('jp').reset_index(drop=True)
