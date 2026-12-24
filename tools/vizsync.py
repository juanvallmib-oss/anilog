"""VIZ / Shonen Jump sync: reads the chapters you've read on viz.com (the same history as the
Shonen Jump app's "Continue reading") and saves them as viz.json in your AniLog sync gist.
The app then moves your manga chapter counts up by themselves.

How it reads: your VIZ sign-in cookie opens viz.com, which hands out a Firebase sign-in for your
account; your reading history lives there (environments/production/users/<you>/series).
Each series is matched to AniList so the app knows which manga it is.

Secrets: VIZ_COOKIE (the remember_token cookie from viz.com), ANILOG_GIST_TOKEN.
Logs are public: counts only, never titles or tokens.
"""
import html, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
FB_KEY = 'AIzaSyC_HAHLGDNEpcJJdjC99E7KadiA1Q4IJIg'  # viz.com's public web Firebase key
FB_PROJECT = 'vizmule'
OUT_FILE = 'viz.json'
WITH_FILE = 'anilog-library.json'


def fail(msg):
    print('VIZ sync failed: ' + msg)
    sys.exit(1)


def req(url, data=None, headers=None, method=None, raw=False):
    h = {'User-Agent': UA, **(headers or {})}
    if isinstance(data, (dict, list)):
        data = json.dumps(data).encode()
        h.setdefault('Content-Type', 'application/json')
    r = urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h, method=method), timeout=30)
    body = r.read().decode('utf-8', 'replace')
    return body if raw else json.loads(body or 'null')


def gh(path, token, body=None, method=None):
    return req('https://api.github.com' + path, body, {'Authorization': 'token ' + token, 'Accept': 'application/vnd.github+json'}, method)


def find_gist(token):
    for page in range(1, 6):
        gists = gh(f'/gists?per_page=100&page={page}', token)
        for g in gists:
            if WITH_FILE in (g.get('files') or {}):
                return g['id']
        if len(gists) < 100:
            break
    fail('no AniLog sync gist found')


def cookie_header(raw):
    raw = raw.strip()
    # Either the bare remember_token value or a "name=value; name=value" cookie string.
    return raw if '=' in raw else 'remember_token=' + raw


def firebase_jwt(cookie):
    for path in ('/account/refresh_login_links', '/account/library', '/'):
        try:
            page = req('https://www.viz.com' + path, headers={'Cookie': cookie, **({'X-Requested-With': 'XMLHttpRequest'} if 'refresh' in path else {})}, raw=True)
        except urllib.error.HTTPError:
            continue
        m = re.search(r'firebaseAuthJWT\s*=\s*["\']([\w.-]{40,})["\']', page)
        if m:
            return m.group(1)
    return None


def fs_value(v):
    if not isinstance(v, dict):
        return None
    for k in ('integerValue', 'doubleValue'):
        if k in v:
            return float(v[k])
    if 'stringValue' in v: return v['stringValue']
    if 'booleanValue' in v: return v['booleanValue']
    if 'timestampValue' in v: return v['timestampValue']
    return None


def read_history(id_token, uid, env='production'):
    base = f'https://firestore.googleapis.com/v1/projects/{FB_PROJECT}/databases/(default)/documents/environments/{env}/users/{uid}/series'
    out, tok = [], ''
    for _ in range(20):
        d = req(base + '?pageSize=300' + ('&pageToken=' + urllib.parse.quote(tok) if tok else ''), headers={'Authorization': 'Bearer ' + id_token})
        for doc in (d or {}).get('documents', []):
            f = {k: fs_value(v) for k, v in (doc.get('fields') or {}).items()}
            ch = f.get('lastReadChapter')
            if not isinstance(ch, float) or ch <= 0 or not f.get('lastReadTS'):
                continue
            out.append({'v': doc['name'].rsplit('/', 1)[-1], 'ch': int(ch), 'ts': f.get('lastReadTS')})
        tok = (d or {}).get('nextPageToken')
        if not tok:
            break
    return out


def series_title(vanity):
    for path in (f'/shonenjump/chapters/{vanity}', f'/vizmanga/chapters/{vanity}'):
        try:
            page = req('https://www.viz.com' + path, raw=True)
        except Exception:
            continue
        m = re.search(r'<title>\s*(?:VIZ\s*\|\s*)?(?:Read\s+)?(.*?)\s+Manga\b', page, re.S)
        if m and m.group(1).strip():
            return html.unescape(m.group(1).strip())
    return vanity.replace('-', ' ').title()


def anilist(title):
    q = ('query($s:String){Page(perPage:8){media(search:$s,type:MANGA,format_in:[MANGA,ONE_SHOT],isAdult:false,sort:[SEARCH_MATCH]){'
         'id chapters popularity startDate{year} title{english romaji} synonyms coverImage{large}}}}')
    norm = lambda x: re.sub(r'[^a-z0-9]', '', (x or '').lower())
    for i in range(3):
        try:
            r = req('https://graphql.anilist.co', {'query': q, 'variables': {'s': title}}, {'Accept': 'application/json'})
            ms = ((r.get('data') or {}).get('Page') or {}).get('media') or []
            exact = [m for m in ms if norm(title) in {norm(m['title'].get('english')), norm(m['title'].get('romaji')), *map(norm, m.get('synonyms') or [])}]
            pool = exact or ms[:3]
            return max(pool, key=lambda m: m.get('popularity') or 0) if pool else None
        except urllib.error.HTTPError as e:
            time.sleep(3 * (i + 1))
    return None


def main():
    gtoken, raw = os.environ.get('ANILOG_GIST_TOKEN', '').strip(), os.environ.get('VIZ_COOKIE', '').strip()
    if not gtoken or not raw:
        print('Not set up yet (secrets VIZ_COOKIE, ANILOG_GIST_TOKEN). Skipping.')
        return
    jwt = firebase_jwt(cookie_header(raw))
    if not jwt:
        fail('VIZ sign-in expired. Copy a fresh remember_token cookie into the VIZ_COOKIE secret.')
    try:
        auth = req(f'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key={FB_KEY}',
                   {'token': jwt, 'returnSecureToken': True}, {'Referer': 'https://www.viz.com/'})
    except urllib.error.HTTPError as e:
        fail(f'Firebase sign-in refused ({e.code})')
    uid = auth.get('localId')
    if not uid:  # signInWithCustomToken doesn't return it: it's the token's user_id
        import base64
        part = auth['idToken'].split('.')[1]
        uid = json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4))).get('user_id')
    env, _, uid = str(uid).rpartition('/')  # Firebase uid is "<env>/<viz user id>"
    hist = read_history(auth['idToken'], uid, env or 'production')
    if not hist and os.environ.get('VIZ_DEBUG'):  # field names and counts only: logs are public
        import collections
        for col in ('series', 'manga'):
            try:
                d = req(f'https://firestore.googleapis.com/v1/projects/{FB_PROJECT}/databases/(default)/documents/environments/{env or "production"}/users/{uid}/{col}?pageSize=300', headers={'Authorization': 'Bearer ' + auth['idToken']})
                docs = (d or {}).get('documents', [])
                c = collections.Counter(f'{k}:{next(iter(v))}' for doc in docs for k, v in (doc.get('fields') or {}).items())
                print(col, len(docs), 'docs', dict(c))
            except urllib.error.HTTPError as e:
                print(col, 'HTTP', e.code)

    gid = find_gist(gtoken)
    prev = {}
    try:
        f = (gh('/gists/' + gid, gtoken).get('files') or {}).get(OUT_FILE)
        if f:
            prev = json.loads(req(f['raw_url'], raw=True) if f.get('truncated') else f['content'])
    except Exception:
        prev = {}
    known = {e['v']: e for e in prev.get('s', []) if isinstance(e, dict) and e.get('v')}

    out, looked = [], 0
    for h in sorted(hist, key=lambda x: x['ts'], reverse=True):
        old = known.get(h['v'])
        e = {k: old[k] for k in ('t', 'id', 'p', 'n', 'y', 'c') if old and k in old} if old else {}
        if not old or 'id' not in old:
            if looked >= 40:  # the rest gets matched next run
                continue
            looked += 1
            e['t'] = series_title(h['v'])
            m = anilist(e['t'])
            time.sleep(1)
            if m:
                e.update({'id': m['id'], 'p': (m.get('coverImage') or {}).get('large') or '',
                          'n': (m.get('title') or {}).get('english') or (m.get('title') or {}).get('romaji') or e['t'],
                          'y': (m.get('startDate') or {}).get('year') or 0, 'c': m.get('chapters') or 0})
            else:
                e['id'] = 0
        out.append({'v': h['v'], **e, 'ch': h['ch'], 'ts': h['ts']})

    changed = [(e['v'], e['ch']) for e in out] != [(e['v'], e['ch']) for e in prev.get('s', []) if isinstance(e, dict)]
    now = int(time.time() * 1000)
    data = {'app': 'anilog-viz', 'v': 1, 'at': now if changed else prev.get('at', now), 'checked': now, 's': out}
    gh('/gists/' + gid, gtoken, {'files': {OUT_FILE: {'content': json.dumps(data, separators=(',', ':'))}}}, 'PATCH')
    print(f'VIZ: {len(out)} series, {sum(1 for e in out if e.get("id"))} matched, {"changed" if changed else "no change"}.')


if __name__ == '__main__':
    main()
