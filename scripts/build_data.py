#!/usr/bin/env python3
"""Build public/data.js from a contest ledger (JSONL).

Only public fields leave the ledger: id, name, kind, due, prize (USD), url, source label.
Usage: python3 scripts/build_data.py LEDGER.jsonl [--today YYYY-MM-DD]
"""
import json, re, sys, datetime
from pathlib import Path
from urllib.parse import urlparse

KRW_PER_USD = 1400  # ledger converts USD prizes at 1,400 KRW
KEEP_CLOSED_DAYS = 30  # closed contests stay (hidden from list) so people can review them
HANGUL = re.compile('[가-힣]')
KOREAN_SITES = ('.kr', 'contestkorea.com', 'linkareer.com', 'allforyoung.com', 'wevity.com', 'thinkcontest.com')
SKIP_STATES = {'중복'}
NAME_OVERRIDE = {'opp-11127': 'Pi Next Hackathon'}
PI_IDS = {'opp-11127'}
# Shown instead of prizeUsd when the official page gives a pool in another currency (https://minepi.com/pi-next/).
PRIZE_TEXT = {'opp-11127': '200,000 USDT total'}
SRC = {'devpost.com': 'Devpost', 'unstop.com': 'Unstop', 'kaggle.com': 'Kaggle', 'herox.com': 'HeroX', 'dorahacks.io': 'DoraHacks',
       'hackster.io': 'Hackster', 'zindi.world': 'Zindi', 'hackerearth.com': 'HackerEarth', 'drivendata.org': 'DrivenData',
       'internshala.com': 'Internshala', 'devfolio.co': 'Devfolio', 'lablab.ai': 'lablab.ai', 'minepi.com': 'minepi.com',
       'devspot.app': 'DevSpot', 'gitcoin.co': 'Gitcoin', 'taikai.network': 'Taikai', 'mlh.io': 'MLH', 'superteam.fun': 'Superteam', 'agorize.com': 'Agorize', 'eventbrite.com': 'Eventbrite'}
KIND = {'해커톤': 'hackathon', '지원금': 'grant'}
# Not contests people build for: quizzes, tests, debate clubs, ambassador roles, jobs.
JUNK = re.compile(r'\b(quiz|mun|ambassador|assessment|test|exam|olympiad|internship|webinar|workshop|recruitment|hiring|apset)\b', re.I)


def source_label(host):
    host = host.lower().removeprefix('www.')
    for dom, label in SRC.items():
        if host == dom or host.endswith('.' + dom):
            return label
    return host


def due_of(row):
    d = row.get('due_date') or ''
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', d):
        return None, False
    m = re.match(r'\d{4}-\d\d-\d\d[ T](\d\d):(\d\d)', (row.get('due') or '').replace('\xa0', ' '))
    if m and m.group(0)[:10] == d and not (m.group(1) == '00' and m.group(2) == '00'):
        return f'{d}T{m.group(1)}:{m.group(2)}', True
    return d, False


def to_contest(row):
    oid = row['id']
    name = NAME_OVERRIDE.get(oid, (row.get('name') or '').strip())
    url = (row.get('url') or '').strip()
    host = urlparse(url).netloc
    if not name or HANGUL.search(name) or not url.startswith('http') or not host:
        return None
    if any(host.endswith(s) for s in KOREAN_SITES) or row.get('state') in SKIP_STATES:
        return None
    if JUNK.search(name):
        return None
    kind = KIND.get(row.get('kind'), 'contest')
    krw = row.get('top_prize_krw') or 0
    # Campus contest boards (Unstop) are mostly local events: keep their hackathons and anything with a prize.
    if source_label(host) == 'Unstop' and kind == 'contest' and not krw:
        return None
    due, known = due_of(row)
    if not due:
        return None
    text = {'prizeText': PRIZE_TEXT[oid]} if oid in PRIZE_TEXT else {}
    return {'id': oid, 'name': name, 'kind': kind, 'due': due, 'timeKnown': known,
            'prizeUsd': round(krw / KRW_PER_USD) if krw else 0, 'src': source_label(host), 'url': url,
            'pi': oid in PI_IDS, **text}


def build(rows, today):
    floor = (today - datetime.timedelta(days=KEEP_CLOSED_DAYS)).isoformat()
    out, seen = [], set()
    for r in rows:
        c = to_contest(r)
        if not c or c['due'][:10] < floor:
            continue
        key = (c['name'].lower(), c['due'][:10])
        if key in seen:
            continue
        seen.add(key)
        out.append(c)
    out.sort(key=lambda c: (c['due'], c['name']))
    return out


def main():
    src = Path(sys.argv[1])
    today = datetime.date.today()
    if '--today' in sys.argv:
        today = datetime.date.fromisoformat(sys.argv[sys.argv.index('--today') + 1])
    rows = [json.loads(l) for l in src.open(encoding='utf-8') if l.strip()]
    data = build(rows, today)
    built = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    root = Path(__file__).resolve().parent.parent
    body = json.dumps({'built': built, 'contests': data}, ensure_ascii=False, separators=(',', ':'))
    (root / 'public' / 'data.js').write_text(f'window.DUESOON_DATA={body};\n', encoding='utf-8')
    (root / 'lib' / 'contests.json').write_text(body, encoding='utf-8')
    print(f'{len(data)} contests, built {built}')


if __name__ == '__main__':
    main()
