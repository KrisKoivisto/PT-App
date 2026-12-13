#!/usr/bin/env python3
"""Small App Store Connect API helper for CI, the same file every app's TestFlight button uses. Reads ASC_KEY_ID, ASC_ISSUER_ID and the key file at ASC_KEY_PATH.

  asc.py team <bundle-id> [name]   print the team id, registering the bundle id first if it is new
  asc.py app <bundle-id>           exit 0 if an App Store Connect app record exists for the bundle id, 3 if not
  asc.py cap <bundle-id> <TYPE>     turn a capability (e.g. HEALTHKIT) on for the bundle id, if it isn't already
  asc.py prune <keep-serial>       revoke Apple Development certificates the cloud builds left behind (each run makes one and
                                   Apple caps them); keeps the one whose serial is given (Kris's Mac) and every distribution cert
  asc.py mac <bundle-id>           let the app's internal TestFlight groups install it on Apple silicon Macs
  asc.py beta <bundle-id>          open the app to friends: an external group "Friends" with a public link, the newest build
                                   in it and sent to Apple's beta review (contact from BETA_CONTACT_* env, never stored here)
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
        if e.code == 401: doctor()
        if soft: return None
        raise SystemExit(2)

_doctored = False
def doctor():
    """Apple said 401, so one of the three secrets is wrong. Says which one looks off without printing any of them.
    A mark is the first 8 characters of a hash: the same secret gives the same mark in every repo, so a run here can
    be compared with a run in a repo whose button works. The key's mark comes from its public half."""
    global _doctored
    if _doctored: return
    _doctored = True
    import hashlib, re
    mark = lambda b: hashlib.sha256(b).hexdigest()[:8]
    # Apple's sample IDs, which the first TestFlight guide showed in its drawings. They have the right shape but are nobody's.
    samples = {'3868721f', '147fad05'}
    def shape(v, pattern, want):
        if not v: return False, 'EMPTY'
        if mark(v.encode()) in samples: return False, "IS APPLE'S SAMPLE VALUE from the guide's old drawing, not yours. It should be " + want
        if v != v.strip(): return False, 'HAS A SPACE OR LINE BREAK around it. Paste it again with nothing before or after'
        if not re.fullmatch(pattern, v): return False, 'WRONG SHAPE (%d characters). It should be %s' % (len(v), want)
        return True, 'shape is right'
    kid = os.environ.get('ASC_KEY_ID', ''); iss = os.environ.get('ASC_ISSUER_ID', '')
    kid_ok, kid_say = shape(kid, r'[A-Z0-9]{10}', 'the Key ID: 10 capital letters and digits')
    iss_ok, iss_say = shape(iss, r'[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', 'the Issuer ID: 36 characters with four dashes')
    try:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        k = serialization.load_pem_private_key(open(os.environ['ASC_KEY_PATH'], 'rb').read(), password=None)
        key_ok = isinstance(k, ec.EllipticCurvePrivateKey) and k.curve.name == 'secp256r1'
        key_say = 'is a real Apple key file' if key_ok else 'IS THE WRONG KIND OF KEY'
        key_mark = mark(k.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo))
    except Exception as e:
        key_ok, key_say, key_mark = False, 'IS NOT A KEY FILE (%s)' % type(e).__name__, 'none'
    lines = ['ASC_KEY_ID: %s. Mark %s' % (kid_say, mark(kid.encode())),
             'ASC_ISSUER_ID: %s. Mark %s' % (iss_say, mark(iss.encode())),
             'ASC_KEY: %s. Mark %s' % (key_say, key_mark)]
    bad = [n for n, ok in (('ASC_KEY_ID', kid_ok), ('ASC_ISSUER_ID', iss_ok), ('ASC_KEY', key_ok)) if not ok]
    verdict = ('Apple refused the key. Fix this secret: ' + ', '.join(bad)) if bad else \
              'Apple refused the key. All three secrets have the right shape, so one belongs to a different key, or the key was revoked.'
    sys.stderr.write('::error::%s\n' % verdict)
    for l in lines: sys.stderr.write(l + '\n')
    f = os.environ.get('GITHUB_STEP_SUMMARY')
    if f: open(f, 'a').write('### ⚠️ %s\n' % verdict + ''.join('- %s\n' % l for l in lines))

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
    attrs = {'capabilityType': ctype}
    if ctype == 'ICLOUD':  # Apple wants the iCloud flavor named; key-value storage is part of either
        attrs['settings'] = [{'key': 'ICLOUD_VERSION', 'options': [{'key': 'XCODE_6'}]}]
    rel = {'bundleId': {'data': {'type': 'bundleIds', 'id': bid}}}
    if call('POST', 'bundleIdCapabilities', {'data': {'type': 'bundleIdCapabilities', 'attributes': attrs, 'relationships': rel}}, soft=True) is None:
        call('POST', 'bundleIdCapabilities', {'data': {'type': 'bundleIdCapabilities', 'attributes': {'capabilityType': ctype}, 'relationships': rel}})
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

BETA_TEXT = ("Have You Seen... picks movies and shows for you from what you rate. Rate a few things you've seen, "
             "then check Picked for you, Top on your services and Leaving soon. Your list stays on your phone.")
WHAT_TO_TEST = "New: Reset in Sort & filter now clears everything (sort, services, rating, year, type), and Sort has an All option. Search shows a title even when it's outside your services, and the poster gets a flag: $ rent or buy, + costs extra (add-on channel or YouTube TV), NOT YOURS (another service), FREE. Tell Kris what's off."

def _one(path):
    d = call('GET', path, soft=True)
    d = (d or {}).get('data')
    return (d[0] if isinstance(d, list) and d else d) or None

def beta(bundle):
    """Friends can install the app from a public TestFlight link. Idempotent: run it again after any upload."""
    app_id = _app_id(bundle)
    email = os.environ.get('BETA_CONTACT_EMAIL', '').strip()
    a = {'contactFirstName': os.environ.get('BETA_CONTACT_FIRST', 'Kris'), 'contactLastName': os.environ.get('BETA_CONTACT_LAST', 'Koivisto'),
         'contactEmail': email, 'demoAccountRequired': False,
         'notes': 'No sign-in needed. The app shows movie and TV picks from TMDB data; ratings stay on the device.'}
    phone = os.environ.get('BETA_CONTACT_PHONE', '').strip()
    if phone: a['contactPhone'] = phone
    # Run after every upload with no contact given: Apple keeps the contact saved the first time.
    if email:
        call('PATCH', 'betaAppReviewDetails/' + app_id, {'data': {'type': 'betaAppReviewDetails', 'id': app_id, 'attributes': a}})
        print('Review contact set')

    loc = {'description': BETA_TEXT}
    if email: loc['feedbackEmail'] = email
    priv = os.environ.get('BETA_PRIVACY_URL', '').strip()
    if priv: loc['privacyPolicyUrl'] = priv
    have = call('GET', 'apps/%s/betaAppLocalizations' % app_id)['data']
    en = next((l for l in have if l['attributes'].get('locale') == 'en-US'), None)
    if en: call('PATCH', 'betaAppLocalizations/' + en['id'], {'data': {'type': 'betaAppLocalizations', 'id': en['id'], 'attributes': loc}})
    else: call('POST', 'betaAppLocalizations', {'data': {'type': 'betaAppLocalizations', 'attributes': dict(loc, locale='en-US'),
               'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}}}}})
    print('Beta description set')

    gs = call('GET', 'apps/%s/betaGroups?limit=50' % app_id)['data']
    g = next((x for x in gs if not x['attributes'].get('isInternalGroup') and x['attributes'].get('name') == 'Friends'), None)
    if not g:
        g = call('POST', 'betaGroups', {'data': {'type': 'betaGroups', 'attributes': {'name': 'Friends', 'publicLinkEnabled': True,
                 'publicLinkLimitEnabled': True, 'publicLinkLimit': 50, 'feedbackEnabled': True},
                 'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}}}}})['data']
        print('Created the external group Friends')
    elif not g['attributes'].get('publicLinkEnabled'):
        g = call('PATCH', 'betaGroups/' + g['id'], {'data': {'type': 'betaGroups', 'id': g['id'], 'attributes': {'publicLinkEnabled': True}}})['data']

    # Right after an upload Apple doesn't list the new build for a while, so wait for that exact one.
    want = os.environ.get('EXPECT_BUILD', '').strip()
    b = None
    for _ in range(80):  # a fresh upload takes 10 to 30 minutes to finish processing
        b = _one('builds?' + urllib.parse.urlencode({'filter[app]': app_id, 'sort': '-uploadedDate', 'limit': 1}))
        ok = b and b['attributes'].get('processingState') == 'VALID' and (not want or b['attributes'].get('version') == want)
        if ok: break
        print('Newest build is', b and b['attributes'].get('version'), b and b['attributes'].get('processingState'), '- waiting for', want or 'a processed one'); time.sleep(30)
    if not ok:
        _summary('### ⚠️ No processed build yet. Run this again in a few minutes.'); raise SystemExit(2)
    bid, ver = b['id'], b['attributes'].get('version')
    if b['attributes'].get('usesNonExemptEncryption') is None:
        call('PATCH', 'builds/' + bid, {'data': {'type': 'builds', 'id': bid, 'attributes': {'usesNonExemptEncryption': False}}}, soft=True)
    bl = call('GET', 'builds/%s/betaBuildLocalizations' % bid)['data']
    if bl: call('PATCH', 'betaBuildLocalizations/' + bl[0]['id'], {'data': {'type': 'betaBuildLocalizations', 'id': bl[0]['id'], 'attributes': {'whatsNew': WHAT_TO_TEST}}}, soft=True)
    else: call('POST', 'betaBuildLocalizations', {'data': {'type': 'betaBuildLocalizations', 'attributes': {'locale': 'en-US', 'whatsNew': WHAT_TO_TEST},
               'relationships': {'build': {'data': {'type': 'builds', 'id': bid}}}}}, soft=True)
    call('POST', 'betaGroups/%s/relationships/builds' % g['id'], {'data': [{'type': 'builds', 'id': bid}]}, soft=True)
    print('Build', ver, 'is in Friends')

    sub = _one('builds/%s/betaAppReviewSubmission' % bid)
    state = sub and sub['attributes'].get('betaReviewState')
    if not state:
        r = call('POST', 'betaAppReviewSubmissions', {'data': {'type': 'betaAppReviewSubmissions',
                 'relationships': {'build': {'data': {'type': 'builds', 'id': bid}}}}}, soft=True)
        if r is None:
            _summary('### ⚠️ Apple refused the beta review submission for build %s. The reason is in the log above.' % ver); raise SystemExit(2)
        state = r['data']['attributes'].get('betaReviewState')
    g = call('GET', 'betaGroups/' + g['id'])['data']
    link = g['attributes'].get('publicLink') or '(Apple has not made the link yet: run again shortly)'
    _summary('### ✅ Friends link: %s\\n\\nBuild %s, Apple beta review: %s. The link installs once review says APPROVED.' % (link, ver, state))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'team': team(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'Ouch')
    elif cmd == 'app': app(sys.argv[2])
    elif cmd == 'cap': cap(sys.argv[2], sys.argv[3])
    elif cmd == 'group': group(sys.argv[2], sys.argv[3])
    elif cmd == 'prune': prune(sys.argv[2])
    elif cmd == 'mac': mac(sys.argv[2])
    elif cmd == 'beta': beta(sys.argv[2])
