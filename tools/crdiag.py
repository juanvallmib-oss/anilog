"""One-off check: how does this Crunchyroll account switch profiles? Prints only shapes, counts and yes/no."""
import base64, hashlib, json, os, urllib.error, urllib.parse, uuid
import crsync as c


def claims(tok):
    try:
        p = tok.split('.')[1]; return json.loads(base64.urlsafe_b64decode(p + '=' * (-len(p) % 4)))
    except Exception:
        return {}


def post_token(fields, cookie=None):
    h = {'Authorization': 'Basic ' + c.WEB_CLIENT, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Origin': c.CR, 'Referer': c.CR + '/'}
    if cookie: h['Cookie'] = cookie
    try:
        return 200, c.req(c.CR + '/auth/v1/token', urllib.parse.urlencode(fields).encode(), h, 'POST')
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200].decode('utf-8', 'replace')


gtoken, key = os.environ['ANILOG_GIST_TOKEN'].strip(), os.environ['CR_KEY'].encode()
gid = c.find_gist(gtoken)
f = c.gh('/gists/' + gid, gtoken)['files'][c.OUT_FILE]
prev = json.loads(f['content'])
rt, dev = c.unseal(key, prev['k']), prev['dev']
tok = c.sign_in(rt, dev)
for k in ('access_token', 'refresh_token'): print('::add-mask::' + (tok.get(k) or 'x'))
new_rt = tok.get('refresh_token') or rt
prev['k'] = c.seal(key, new_rt)
c.gh('/gists/' + gid, gtoken, {'files': {c.OUT_FILE: {'content': json.dumps(prev, separators=(',', ':'))}}}, 'PATCH')
print('token response keys:', sorted(tok.keys()))
cl = claims(tok['access_token'])
print('access token claim keys:', sorted(cl.keys()))
cur = tok.get('profile_id') or cl.get('profile_id') or cl.get('pid')
auth = {'Authorization': 'Bearer ' + tok['access_token']}
want = 'dfa9fbabd477a777'  # sha256 of the profile name, first 16 hex
target = None
for path in ('/accounts/v1/me/multiprofile', '/accounts/v1/me/profiles'):
    try:
        mp = c.req(c.CR + path, headers=auth)
    except urllib.error.HTTPError as e:
        print(path, 'HTTP', e.code); continue
    print(path, 'keys:', sorted(mp.keys()) if isinstance(mp, dict) else type(mp).__name__)
    profs = mp.get('profiles') if isinstance(mp, dict) else mp
    if isinstance(profs, list):
        print('profiles:', len(profs), 'item keys:', sorted(profs[0].keys()) if profs else [])
        for i, p in enumerate(profs):
            name = str(p.get('profile_name') or p.get('username') or '').lower()
            pid = p.get('profile_id')
            norm = ''.join(ch for ch in name if ch.isalnum())
            # contains "shadyrib" (8 letters), checked through the hash so the name stays out of the repo
            hit = any(hashlib.sha256(norm[k:k + 8].encode()).hexdigest()[:16] == want for k in range(max(1, len(norm) - 7)))
            print(f'  profile {i}: is_current={pid == cur} is_primary={p.get("is_primary")} matches={hit}')
            if hit: target = pid
    break
print('found target profile:', bool(target))
if target:
    tries = [
        ('refresh_token_profile_id + refresh_token', {'grant_type': 'refresh_token_profile_id', 'refresh_token': new_rt, 'profile_id': target, 'device_id': dev, 'device_type': 'Chrome on macOS'}, None),
        ('refresh_token_profile_id + cookie', {'grant_type': 'refresh_token_profile_id', 'profile_id': target, 'device_id': dev, 'device_type': 'Chrome on macOS'}, f'device_id={dev}; etp_rt={new_rt}'),
        ('etp_rt_cookie + profile_id', {'grant_type': 'etp_rt_cookie', 'profile_id': target, 'device_id': dev, 'device_type': 'Chrome on macOS'}, f'device_id={dev}; etp_rt={new_rt}'),
        ('refresh_token + profile_id', {'grant_type': 'refresh_token', 'refresh_token': new_rt, 'profile_id': target, 'device_id': dev, 'device_type': 'Chrome on macOS', 'scope': 'offline_access'}, None),
    ]
    for label, fields, cookie in tries:
        code, r = post_token(fields, cookie)
        if code == 200 and isinstance(r, dict) and r.get('access_token'):
            for k in ('access_token', 'refresh_token'): print('::add-mask::' + (r.get(k) or 'x'))
            cl2 = claims(r['access_token'])
            got = r.get('profile_id') or cl2.get('profile_id')
            print(f'{label}: 200, switched_to_target={got == target}, new_refresh={bool(r.get("refresh_token"))}')
            if got == target:
                acct = r.get('account_id') or cl2.get('account_id') or tok.get('account_id')
                h = {'Authorization': 'Bearer ' + r['access_token']}
                j = c.req(f'{c.CR}/content/v2/{acct}/watch-history?page_size=100&page=1', headers=h)
                out = []; c.episodes(j.get('data') or [], out)
                print('  target profile history entries on page 1:', len(out))
                break
        else:
            print(f'{label}: HTTP {code} {str(r)[:160]}')
