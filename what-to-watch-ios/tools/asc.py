#!/usr/bin/env python3
"""Small App Store Connect API helper for CI (copied from the dame repo). Reads ASC_KEY_ID, ASC_ISSUER_ID and the key file at ASC_KEY_PATH.

  asc.py team <bundle-id> [name]   print the team id, registering the bundle id first if it is new
  asc.py app <bundle-id>           exit 0 if an App Store Connect app record exists for the bundle id, 3 if not
  asc.py cap <bundle-id> <TYPE>     turn a capability (e.g. HEALTHKIT) on for the bundle id, if it isn't already
  asc.py prune <keep-serial>       revoke Apple Development certificates the cloud builds left behind (each run makes one and
                                   Apple caps them); keeps the one whose serial is given (Kris's Mac) and every distribution cert
  asc.py mac <bundle-id>           let the app's internal TestFlight groups install it on Apple silicon Macs
  asc.py group <bundle-id> <from-bundle-id>   make sure the app has an internal "Kris" group that gets every build,
                                   with the same testers as the other app's internal groups (best effort)
"""
import json, os, sys, time, urllib.request, urllib.error, urllib.parse
import jwt  # PyJWT

API = 'https://api.appstoreconnect.apple.com/v1/'

def token():
    key = open(os.environ['ASC_KEY_PATH']).read()
    now = int(time.time())
    return jwt.encode({'iss': os.environ['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'}, key,
                      algorithm='ES256', headers={'kid': os.environ['ASC_KEY_ID'], 'typ': 'JWT'})

def call(method, path, body=None, soft=False):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read(); return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        msg = e.read().decode()[:600]
        sys.stderr.write('App Store Connect said %s: %s\n' % (e.code, msg))
        if soft: return None
        raise SystemExit(2)

def team(bundle, name):
    found = call('GET', 'bundleIds?' + urllib.parse.urlencode({'filter[identifier]': bundle, 'limit': 5}))['data']
    found = [b for b in found if b['attributes']['identifier'] == bundle]
    if not found:
        sys.stderr.write('Registering bundle id %s\n' % bundle)
        found = [call('POST', 'bundleIds', {'data': {'type': 'bundleIds', 'attributes': {'identifier': bundle, 'name': name, 'platform': 'IOS'}}})['data']]
    print(found[0]['attributes']['seedId'])

def app(bundle):
    found = call('GET', 'apps?' + urllib.parse.urlencode({'filter[bundleId]': bundle}))['data']
    if found:
        print(found[0]['attributes']['name']); return
    raise SystemExit(3)

def cap(bundle, ctype):
    found = call('GET', 'bundleIds?' + urllib.parse.urlencode({'filter[identifier]': bundle, 'limit': 5}))['data']
    found = [b for b in found if b['attributes']['identifier'] == bundle]
    if not found: raise SystemExit(3)
    bid = found[0]['id']
    have = [c['attributes'].get('capabilityType') for c in call('GET', 'bundleIds/%s/bundleIdCapabilities' % bid)['data']]
    if ctype in have: print(ctype, 'already on'); return
    call('POST', 'bundleIdCapabilities', {'data': {'type': 'bundleIdCapabilities', 'attributes': {'capabilityType': ctype},
         'relationships': {'bundleId': {'data': {'type': 'bundleIds', 'id': bid}}}}})
    print(ctype, 'turned on')

def _app_id(bundle):
    found = call('GET', 'apps?' + urllib.parse.urlencode({'filter[bundleId]': bundle}))['data']
    if not found: raise SystemExit(3)
    return found[0]['id']

def _internal_groups(app_id):
    gs = call('GET', 'apps/%s/betaGroups?limit=50' % app_id)['data']
    return [g for g in gs if g['attributes'].get('isInternalGroup')]

def _summary(line):
    print(line)
    f = os.environ.get('GITHUB_STEP_SUMMARY')
    if f: open(f, 'a').write(line + '\n')

def group(bundle, src):
    """Kris is always a tester: an internal group with every build, holding everyone in the other app's internal groups.
    Adds each tester on their own (one bad one used to sink the whole list with a 409), and if Apple refuses the plain
    add, invites them into the group by email, which is how App Store Connect's own website does it."""
    app_id = _app_id(bundle)
    gs = _internal_groups(app_id)
    if gs:
        g = gs[0]
    else:
        sys.stderr.write('Creating the internal group Kris\n')
        g = call('POST', 'betaGroups', {'data': {'type': 'betaGroups', 'attributes': {'name': 'Kris', 'isInternalGroup': True, 'hasAccessToAllBuilds': True},
                 'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}}}}})['data']
    def members():
        return {t['attributes'].get('email', '').lower() for t in call('GET', 'betaGroups/%s/betaTesters?limit=200' % g['id'])['data']}
    have = members()
    want = {}
    for sg in _internal_groups(_app_id(src)):
        for t in call('GET', 'betaGroups/%s/betaTesters?limit=200' % sg['id'])['data']:
            want[t['attributes'].get('email', '').lower()] = t
    missing = []
    for email, t in want.items():
        if email in have: continue
        if call('POST', 'betaGroups/%s/relationships/betaTesters' % g['id'], {'data': [{'type': 'betaTesters', 'id': t['id']}]}, soft=True) is not None: continue
        a = t['attributes']
        r = call('POST', 'betaTesters', {'data': {'type': 'betaTesters',
                 'attributes': {'email': a.get('email'), 'firstName': a.get('firstName') or '', 'lastName': a.get('lastName') or ''},
                 'relationships': {'betaGroups': {'data': [{'type': 'betaGroups', 'id': g['id']}]}}}}, soft=True)
        if r is None: missing.append(email)
    have = members()
    missing = [e for e in want if e not in have]
    if missing:
        _summary('### ⚠️ Not a tester yet on %s: %d of %d. Add in App Store Connect: TestFlight → Internal Testing → %s → Testers +' % (bundle, len(missing), len(want), g['attributes']['name']))
        raise SystemExit(2)
    _summary('### ✅ Testers on %s (group %s): %d, every build' % (bundle, g['attributes']['name'], len(have)))

def mac(bundle):
    for g in _internal_groups(_app_id(bundle)):
        if g['attributes'].get('iosBuildsAvailableForAppleSiliconMac'): continue
        call('PATCH', 'betaGroups/%s' % g['id'], {'data': {'type': 'betaGroups', 'id': g['id'],
             'attributes': {'iosBuildsAvailableForAppleSiliconMac': True}}})
    _summary('### Mac: builds of %s install on Apple silicon Macs through TestFlight' % bundle)

def prune(keep):
    keep = keep.upper().lstrip('0')
    certs = call('GET', 'certificates?limit=200')['data']
    dev = [c for c in certs if c['attributes'].get('certificateType') in ('DEVELOPMENT', 'IOS_DEVELOPMENT')]
    gone = 0
    for c in dev:
        if (c['attributes'].get('serialNumber') or '').upper().lstrip('0') == keep: continue
        if call('DELETE', 'certificates/%s' % c['id'], soft=True) is not None: gone += 1
    print('development certificates: %d, revoked %d, kept the Mac one' % (len(dev), gone))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'team': team(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'Ouch')
    elif cmd == 'app': app(sys.argv[2])
    elif cmd == 'cap': cap(sys.argv[2], sys.argv[3])
    elif cmd == 'group': group(sys.argv[2], sys.argv[3])
    elif cmd == 'prune': prune(sys.argv[2])
    elif cmd == 'mac': mac(sys.argv[2])
