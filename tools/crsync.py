"""Crunchyroll → AniLog, automatically (set up for Alex).

Runs on GitHub Actions every 30 minutes. Signs in to Crunchyroll with your browser's
sign-in cookie (etp_rt, saved as the CR_ETP_RT secret), reads your watch history and saves
it to a secret gist (file CR_OUT). The friend page named in data-crgist reads that gist
when it opens and ticks the episodes that were finished.

The log is public (public repo), so this prints only counts, never titles or tokens.
Secrets: CR_ETP_RT, CR_KEY (encrypts the refreshed sign-in kept in the gist), ANILOG_GIST_TOKEN.
"""
import base64, hashlib, hmac, json, os, sys, time, urllib.error, urllib.parse, urllib.request, uuid

CR = os.environ.get('CR_BASE', 'https://www.crunchyroll.com')
WEB_CLIENT = 'bm9haWhkZXZtXzZpeWcwYThsMHE6'  # Crunchyroll website's public client id
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
OUT_FILE = os.environ.get('CR_OUT', 'anilog-alex-crunchyroll.json')


def fail(msg):
    print('::error::' + msg)
    sys.exit(1)


def req(url, data=None, headers=None, method=None):
    r = urllib.request.Request(url, data=data, headers={'User-Agent': UA, 'Accept': 'application/json', **(headers or {})}, method=method)
    with urllib.request.urlopen(r, timeout=40) as res:
        return json.load(res)


# --- small stdlib-only encryption for the refreshed sign-in (HMAC-SHA256 stream + tag) ---
def _stream(key, nonce, n):
    out, i = b'', 0
    while len(out) < n:
        out += hmac.new(key, nonce + i.to_bytes(4, 'big'), hashlib.sha256).digest(); i += 1
    return out[:n]


def seal(key, text):
    nonce, raw = os.urandom(16), text.encode()
    ct = bytes(a ^ b for a, b in zip(raw, _stream(key, nonce, len(raw))))
    return base64.b64encode(nonce + hmac.new(key, nonce + ct, hashlib.sha256).digest()[:16] + ct).decode()


def unseal(key, blob):
    try:
        b = base64.b64decode(blob); nonce, tag, ct = b[:16], b[16:32], b[32:]
        if not hmac.compare_digest(tag, hmac.new(key, nonce + ct, hashlib.sha256).digest()[:16]): return None
        return bytes(a ^ b for a, b in zip(ct, _stream(key, nonce, len(ct)))).decode()
    except Exception:
        return None


def gh(path, token, body=None, method=None):
    return req(os.environ.get('GH_BASE', 'https://api.github.com') + path, json.dumps(body).encode() if body is not None else None,
               {'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json'}, method)


def find_gist(token, out_file=None, with_file=None):
    # with_file: write into the gist that holds this file (your AniLog sync gist) instead of a gist of its own.
    out_file = out_file or OUT_FILE
    want = with_file or out_file
    for page in range(1, 11):
        lst = gh(f'/gists?per_page=100&page={page}', token)
        for g in lst:
            if want in (g.get('files') or {}): return g['id']
        if len(lst) < 100: break
    if with_file: fail('No AniLog sync gist found. Turn on GitHub sync in AniLog first (Settings → Sync with GitHub).')
    made = gh('/gists', token, {'description': 'AniLog Crunchyroll history (updated by the anilog repo)', 'public': False,
                                'files': {out_file: {'content': json.dumps({'app': 'anilog-cr', 'v': 1, 'at': 0, 's': []})}}}, 'POST')
    return made['id']


def sign_in(etp_rt, device):
    body = urllib.parse.urlencode({'device_id': device, 'device_type': 'Chrome on macOS', 'grant_type': 'etp_rt_cookie'}).encode()
    return req(CR + '/auth/v1/token', body, {
        'Authorization': 'Basic ' + WEB_CLIENT, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Origin': CR, 'Referer': CR + '/', 'Cookie': f'device_id={device}; etp_rt={etp_rt}'}, 'POST')


def switch_profile(rt, device, pid):
    """Token for another profile on the same account. Crunchyroll's website uses refresh_token_profile_id."""
    body = urllib.parse.urlencode({'grant_type': 'refresh_token_profile_id', 'refresh_token': rt, 'profile_id': pid,
                                   'device_id': device, 'device_type': 'Chrome on macOS'}).encode()
    try:
        return req(CR + '/auth/v1/token', body, {'Authorization': 'Basic ' + WEB_CLIENT, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                                  'Origin': CR, 'Referer': CR + '/'}, 'POST')
    except urllib.error.HTTPError as e:
        print('profile switch (refresh token) failed:', e.code)
    body = urllib.parse.urlencode({'grant_type': 'refresh_token_profile_id', 'profile_id': pid, 'device_id': device, 'device_type': 'Chrome on macOS'}).encode()
    return req(CR + '/auth/v1/token', body, {'Authorization': 'Basic ' + WEB_CLIENT, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                              'Origin': CR, 'Referer': CR + '/', 'Cookie': f'device_id={device}; etp_rt={rt}'}, 'POST')


def mask(tok):
    for k in ('access_token', 'refresh_token'):
        if tok.get(k): print('::add-mask::' + tok[k])


def extra_profile(gtoken, acct, rt, device, primary, profs):
    """CR_ALSO_PROFILE (a profile name, e.g. a friend on your account): read that profile's history into CR_ALSO_OUT
    in a secret gist of its own, then switch back. Returns the refresh token to keep (always your own profile's)."""
    name, out_file = os.environ.get('CR_ALSO_PROFILE', '').strip().lower(), os.environ.get('CR_ALSO_OUT', '').strip()
    if not name or not out_file: return rt
    p = next((x for x in profs if str(x.get('profile_name') or '').strip().lower() == name), None)
    if not p: print('::warning::No Crunchyroll profile with that name on this account.'); return rt
    tok = switch_profile(rt, device, p['profile_id']); mask(tok)
    rt2 = tok.get('refresh_token') or rt
    try:
        gid = find_gist(gtoken, out_file)
        f = (gh('/gists/' + gid, gtoken).get('files') or {}).get(out_file) or {}
        try: prev = json.loads(f.get('content') or '{}')
        except Exception: prev = {}
        a2 = {'Authorization': 'Bearer ' + tok['access_token']}
        s_out, changed, n = read_history(acct, a2, prev)
        wl = read_watchlist(acct, a2)
        if wl is None: wl = prev.get('w') or []
        elif wl != (prev.get('w') or []): changed = True
        now = int(time.time() * 1000)
        out = {'app': 'anilog-cr', 'v': 1, 'auto': True, 'signedIn': True, 'at': now if changed else prev.get('at', now), 'checked': now, 's': s_out, 'w': wl}
        gh('/gists/' + gid, gtoken, {'files': {out_file: {'content': json.dumps(out, separators=(',', ':'))}}}, 'PATCH')
        print(f"second profile: read {n} history entries; {sum(len(x['e']) for x in s_out)} episodes across {len(s_out)} shows; watchlist {len(wl)}; changed={changed}")
    finally:
        # A new refresh token from the switch may belong to that profile: switch back so the saved sign-in stays yours.
        if rt2 != rt:
            back = switch_profile(rt2, device, primary); mask(back)
            rt = back.get('refresh_token') or rt2
    return rt


def episodes(obj, out):
    if isinstance(obj, list):
        for v in obj: episodes(v, out)
        return
    if not isinstance(obj, dict): return
    p = obj.get('panel') if isinstance(obj.get('panel'), dict) and obj['panel'].get('episode_metadata') else (obj if obj.get('episode_metadata') else None)
    if p:
        m = p['episode_metadata']
        ep = m.get('episode_number') if m.get('episode_number') is not None else m.get('sequence_number')
        try: ep = float(ep)
        except (TypeError, ValueError): return
        if not m.get('series_title') or ep < 1 or ep != int(ep): return
        dur, ph = m.get('duration_ms') or 0, obj.get('playhead', p.get('playhead')) or 0
        done = bool(obj.get('fully_watched') or p.get('fully_watched') or (dur and ph * 1000 >= dur * 0.85))
        played = obj.get('date_played') or p.get('date_played') or ''
        try: at = int(time.mktime(time.strptime(played[:19], '%Y-%m-%dT%H:%M:%S')) - time.timezone)
        except Exception: at = 0
        out.append((str(m['series_title']), str(m.get('season_title') or ''), int(m.get('season_number') or 1), int(ep), at, 1 if done else 0))
        return
    for v in obj.values(): episodes(v, out)


def read_watchlist(acct, auth):
    """Your Crunchyroll watchlist as [[title, 'm' movie | 's' series], ...], newest first; None if it can't be read."""
    for path in (f'/content/v2/discover/{acct}/watchlist', f'/content/v2/{acct}/watchlist'):
        try:
            j = req(CR + path + '?' + urllib.parse.urlencode({'order': 'desc', 'n': 1000, 'locale': 'en-US'}), headers=auth)
        except urllib.error.HTTPError as e:
            print('watchlist', 'discover' if 'discover' in path else 'plain', 'HTTP', e.code); continue
        out, seen = [], set()
        for it in j.get('data') or []:
            p = it.get('panel') if isinstance(it.get('panel'), dict) else it
            kind = p.get('type')
            if kind == 'episode':
                t, kind = (p.get('episode_metadata') or {}).get('series_title'), 'series'
            else:
                t = p.get('title')
            if not t or t in seen: continue
            seen.add(t); out.append([str(t), 'm' if kind == 'movie_listing' else 's'])
        return out
    return None


def read_history(acct, auth, prev):
    # Merge with what we had: first run reads everything, later runs the newest 200.
    merged = {}
    for grp in prev.get('s') or []:
        for s, e, at, d in grp.get('e') or []:
            merged[(grp['t'], s, e)] = [grp['t'], (grp.get('st') or [''])[0], s, e, at, d]
    full, got = not merged, []
    # Crunchyroll serves at most 10 pages of 100 (the newest 1,000 episodes); past that it says "invalid page".
    for page in range(1, 11 if full else 3):
        q = urllib.parse.urlencode({'page_size': 100, 'page': page, 'locale': 'en-US'})
        try:
            j = req(f'{CR}/content/v2/{acct}/watch-history?{q}', headers=auth)
        except urllib.error.HTTPError as e:
            body = e.read()[:300].decode('utf-8', 'replace')
            if e.code == 400 and page > 1 and '"page"' in body: break
            print(f'history page {page}: HTTP {e.code} {body.replace(acct, "<account>")}')
            raise
        before = len(got); episodes(j.get('data') or [], got)
        if not j.get('data') or len(got) == before: break
    for t, st, s, e, at, d in got:
        old = merged.get((t, s, e))
        merged[(t, s, e)] = [t, st or (old and old[1]) or '', s, e, max(at, old[4] if old else 0), max(d, old[5] if old else 0)]
    series = {}
    for t, st, s, e, at, d in merged.values():
        g2 = series.setdefault(t, {'t': t, 'st': [], 'e': []})
        if st and st not in g2['st'] and len(g2['st']) < 6: g2['st'].append(st)
        g2['e'].append([s, e, at, d])
    s_out = sorted(series.values(), key=lambda x: x['t'])
    for x in s_out: x['e'].sort()

    # Only episodes count as a change (show subtitles can come back in a different order).
    sig = lambda ss: sorted((x['t'], tuple(map(tuple, x['e']))) for x in ss)
    for x in s_out:
        old = next((y for y in prev.get('s') or [] if y['t'] == x['t']), None)
        if old: x['st'] = (old.get('st') or []) + [t for t in x['st'] if t not in (old.get('st') or [])][:6 - len(old.get('st') or [])]
    changed = sig(s_out) != sig(prev.get('s') or [])
    return s_out, changed, len(got)


def main():
    gtoken, key = os.environ.get('ANILOG_GIST_TOKEN', '').strip(), os.environ.get('CR_KEY', '').encode()
    secret_rt = os.environ.get('CR_ETP_RT', '').strip().replace('etp_rt=', '')
    if not gtoken or not key or not secret_rt:
        print('Not set up yet (secrets CR_ETP_RT, CR_KEY, ANILOG_GIST_TOKEN). Skipping.')
        return
    gid = find_gist(gtoken, OUT_FILE, os.environ.get('CR_GIST_WITH'))
    g = gh('/gists/' + gid, gtoken)
    f = (g.get('files') or {}).get(OUT_FILE)
    prev = {}
    if f:
        text = f.get('content') or ''
        if f.get('truncated') and f.get('raw_url'):
            text = urllib.request.urlopen(urllib.request.Request(f['raw_url'], headers={'Authorization': 'Bearer ' + gtoken})).read().decode()
        try: prev = json.loads(text)
        except Exception: prev = {}
    device = prev.get('dev') or str(uuid.uuid4())
    # The secret changes when you set it again; then it wins over the saved one.
    secret_fp = hashlib.sha256(secret_rt.encode()).hexdigest()[:12]
    saved = unseal(key, prev['k']) if prev.get('k') and prev.get('kf') == secret_fp else None
    tok = None
    for rt in [x for x in (saved, secret_rt) if x]:
        try: tok = sign_in(rt, device); break
        except urllib.error.HTTPError as e: print('sign-in attempt failed:', e.code)
    if not tok or not tok.get('access_token'):
        fail('Crunchyroll sign-in failed. Copy a fresh sign-in with the Chrome extension and update the CR_ETP_RT secret.')
    print('::add-mask::' + tok['access_token'])
    if tok.get('refresh_token'): print('::add-mask::' + tok['refresh_token'])
    new_rt = tok.get('refresh_token') or saved
    if new_rt and new_rt != saved:
        keep = {**prev, 'app': 'anilog-cr', 'v': 1, 'dev': device, 'kf': secret_fp, 'k': seal(key, new_rt)}
        keep.setdefault('s', []); keep.setdefault('at', 0)
        gh('/gists/' + gid, gtoken, {'files': {OUT_FILE: {'content': json.dumps(keep, separators=(',', ':'))}}}, 'PATCH')
        prev, saved = keep, new_rt
    auth = {'Authorization': 'Bearer ' + tok['access_token']}
    acct = tok.get('account_id') or req(CR + '/accounts/v1/me', headers=auth).get('account_id')
    if not acct: fail('Could not find the Crunchyroll account id.')

    # Make sure the saved sign-in is on your own (primary) profile.
    profs, primary = [], None
    try:
        profs = req(CR + '/accounts/v1/me/multiprofile', headers=auth).get('profiles') or []
        primary = next((x['profile_id'] for x in profs if x.get('is_primary')), None)
    except urllib.error.HTTPError as e:
        print('profile list failed:', e.code)
    if primary and tok.get('profile_id') and tok['profile_id'] != primary:
        tok = switch_profile(new_rt, device, primary); mask(tok)
        new_rt = tok.get('refresh_token') or new_rt
        auth = {'Authorization': 'Bearer ' + tok['access_token']}
    s_out, changed, n_got = read_history(acct, auth, prev)
    wl = read_watchlist(acct, auth)
    if wl is None: wl = prev.get('w') or []
    elif wl != (prev.get('w') or []): changed = True
    if primary:
        try: new_rt = extra_profile(gtoken, acct, new_rt, device, primary, profs)
        except Exception as e: print('::warning::Second profile failed:', type(e).__name__, getattr(e, 'code', ''))
    # Saved every run: 'checked' is when we last read Crunchyroll (shown in the app), 'at' when episodes last changed.
    now = int(time.time() * 1000)
    out = {'app': 'anilog-cr', 'v': 1, 'auto': True, 'signedIn': True, 'at': now if changed else prev.get('at', now), 'checked': now,
           'dev': device, 'kf': secret_fp, 'k': seal(key, new_rt) if new_rt else None, 's': s_out, 'w': wl}
    gh('/gists/' + gid, gtoken, {'files': {OUT_FILE: {'content': json.dumps(out, separators=(',', ':'))}}}, 'PATCH')
    print(f"read {n_got} history entries; {sum(len(x['e']) for x in s_out)} episodes across {len(s_out)} shows; watchlist {len(wl)}; changed={changed}")


if __name__ == '__main__':
    main()
