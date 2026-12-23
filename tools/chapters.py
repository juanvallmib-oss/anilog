"""Builds data/chapters.json: the latest chapter (and weekly release day) of popular
ongoing manga, so AniLog can show "chapters left" without you typing anything.

AniList lists the manga (most popular that are still coming out); MangaDex, matched by
the AniList id it links to, gives the newest chapter. Runs daily on GitHub Actions.
Usage: python3 tools/chapters.py [how many manga, default 400]
"""
import collections, datetime, json, os, sys, time, urllib.parse, urllib.request

UA = {'User-Agent': 'anilog-chapters/1.0'}
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'chapters.json')
N = int(sys.argv[1]) if len(sys.argv) > 1 else 400


def get(url, tries=3):
    for i in range(tries):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))


def anilist(query, variables):
    req = urllib.request.Request('https://graphql.anilist.co', data=json.dumps({'query': query, 'variables': variables}).encode(),
                                 headers={**UA, 'Content-Type': 'application/json', 'Accept': 'application/json'})
    return json.load(urllib.request.urlopen(req, timeout=30))['data']


def popular_ongoing(n):
    out = []
    for page in range(1, n // 50 + 2):
        d = anilist('query($p:Int){Page(page:$p,perPage:50){media(type:MANGA,status:RELEASING,sort:POPULARITY_DESC,isAdult:false){id title{romaji english}}}}', {'p': page})
        out += d['Page']['media']
        time.sleep(1)
        if len(out) >= n:
            break
    return out[:n]


def mangadex_id(m):
    for t in [m['title']['romaji'], m['title']['english']]:
        if not t:
            continue
        d = get('https://api.mangadex.org/manga?' + urllib.parse.urlencode({'title': t, 'limit': 10}))
        time.sleep(0.25)
        for x in d.get('data', []):
            if str((x['attributes'].get('links') or {}).get('al')) == str(m['id']):
                return x['id']
    return None


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def latest_and_day(mid):
    f = get(f'https://api.mangadex.org/chapter?manga={mid}&translatedLanguage[]=en&order[chapter]=desc&limit=30&includeExternalUrl=1&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica')
    time.sleep(0.25)
    seen, rel = {}, []
    for c in f.get('data', []):
        a = c['attributes']
        n = num(a.get('chapter'))
        if n is None or n in seen:
            continue
        seen[n] = a.get('publishAt') or a.get('readableAt')
    agg = get(f'https://api.mangadex.org/manga/{mid}/aggregate?translatedLanguage[]=en')
    time.sleep(0.25)
    nums = [num(c.get('chapter')) for v in (agg.get('volumes') or {}).values() for c in (v.get('chapters') or {}).values()]
    nums = [n for n in nums + list(seen) if n is not None and n < 5000]
    if not nums:
        return None
    latest = int(max(nums))
    # Weekly? Look at whole-number chapters from the last 10 weeks.
    now = datetime.datetime.now(datetime.timezone.utc)
    for n, p in seen.items():
        if p and n == int(n):
            d = datetime.datetime.fromisoformat(p.replace('Z', '+00:00'))
            if (now - d).days <= 70:
                rel.append(d)
    day, last = -1, None
    if rel:
        rel.sort()
        last = rel[-1].date().isoformat()
    if len(rel) >= 3:
        gaps = [(b - a).days for a, b in zip(rel, rel[1:])]
        days = collections.Counter(d.weekday() for d in rel)  # Monday = 0
        wd, cnt = days.most_common(1)[0]
        # Weekly with the odd week off (like One Piece): gaps are whole weeks and one-week gaps are common.
        whole = sum(1 for g in gaps if min(g % 7, 7 - g % 7) <= 1) / len(gaps)
        one = sum(1 for g in gaps if 6 <= g <= 8) / len(gaps)
        if whole >= 0.8 and one >= 0.4 and cnt / len(rel) >= 0.6 and (now - rel[-1]).days <= 14:
            day = (wd + 1) % 7  # JavaScript: Sunday = 0
    return latest, day, last


def main():
    out = {}
    for i, m in enumerate(popular_ongoing(N)):
        try:
            mid = mangadex_id(m)
            if not mid:
                continue
            r = latest_and_day(mid)
            if r:
                out[str(m['id'])] = list(r)
        except Exception as e:
            print('skip', m['id'], e, file=sys.stderr)
        if i % 25 == 0:
            print(i, len(out), file=sys.stderr)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as fh:
        json.dump({'t': int(time.time()), 'src': 'MangaDex', 'm': out}, fh, separators=(',', ':'), sort_keys=True)
    print('wrote', len(out), 'manga', file=sys.stderr)


if __name__ == '__main__':
    main()
