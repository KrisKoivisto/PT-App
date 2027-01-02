#!/usr/bin/env python3
"""Small App Store Connect API helper for CI, the same file every app's TestFlight button uses. Reads ASC_KEY_ID, ASC_ISSUER_ID and the key file at ASC_KEY_PATH.

  asc.py team <bundle-id> [name]   print the team id, registering the bundle id first if it is new
  asc.py app <bundle-id>           exit 0 if an App Store Connect app record exists for the bundle id, 3 if not
  asc.py cap <bundle-id> <TYPE>     turn a capability (e.g. HEALTHKIT) on for the bundle id, if it isn't already
  asc.py prune <keep-serial>       NOT USED by builds any more, see devcert.py (it would revoke the shared certificate). Revokes Apple Development certificates the cloud builds left behind (each run makes one and
                                   Apple caps them); keeps the one whose serial is given (Kris's Mac) and every distribution cert
  asc.py mac <bundle-id>           let the app's internal TestFlight groups install it on Apple silicon Macs
  asc.py beta <bundle-id>          open the app to friends: an external group "Friends" with a public link, the newest build
                                   in it and sent to Apple's beta review (contact from BETA_CONTACT_* env, never stored here)
  asc.py store <bundle-id>         fill the App Store listing (text, screenshots, build, review notes) for the editable version and
                                   print what is still missing. Never sends it to review. Idempotent.
  asc.py status <bundle-id>        read only: version states, review submissions and their items, attached build, reviewer notes
  asc.py avail <bundle-id>         read only: where the app is on sale (territories), its price schedule and its app record flags
  asc.py setavail <bundle-id>      put the app on sale in every territory except mainland China (needs a licence), free, new territories on.
                                   Only does anything when the app has NO availability record yet; otherwise it just prints what is there.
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
    url = (API.replace('v1/', '') + path) if path.startswith('v2/') else API + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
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

BETA_TEXT = ("What Should I Watch? picks movies and shows for you from what you rate. Rate a few things you've seen, "
             "then check Picked for you, Top on your services and Leaving soon. Your list stays on your phone.")
WHAT_TO_TEST = "New: Share asks for your first name once, and the link your friend opens says \"Kris thinks you'll like...\", lists where it streams, and has the app and web as icons. If this phone has a Movie of the Night key, tapping a service opens the title right there. Change your name in Settings. Tell Kris what's off."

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

# ---------------------------------------------------------------------------------------------------------------------
# The App Store listing. Text and pictures live in what-to-watch-ios/store (listing.md is the human copy; this is the same words).
WHATS_NEW = {
    '1.0.2': "No more zooming in when you search or type anywhere in the app.\nShared titles now use our own web address, and Get the app on a shared page goes straight to the App Store.",
    '1.0.3': "Picked for you no longer asks if you're caught up on new seasons. It only shows picks built from your ratings.",
    '1.0.4': "Search now understands a name plus a topic. Try \"Brad Pitt dog\" and you get his dog movie, not every dog show.",
    '1.0.5': "Search finds titles that spell numbers with digits: type \"seven\" and Se7en comes up first.\nNo limit on how many favorite genres, kinds or actors you pick.",
    '1.0.6': "One tap play is now the headline: tick your services, tap a logo, it opens on that title.\nTap a shared title link and it opens right in the app.\nTap the search box to see your recent searches and the titles you opened last, one tap to jump back in.\nSearch finds titles that spell numbers with digits: type \"seven\" and Se7en comes up first.\nNo limit on how many favorite genres, kinds or actors you pick.",
}

LISTING = {
    'name': 'What Should I Watch?',
    'subtitle': 'One tap play on your services',
    'description': (
        "ONE TAP PLAY on the services you pay for.\n\n"
        "Tick your streaming services once. Find something, tap its logo, and it opens right on that title. No searching again inside five apps.\n\n"
        "BETTER THAN A DATABASE\n"
        "Movie sites tell you what a title is. What Should I Watch? tells you what you can watch tonight on what you already pay for, flags what costs extra, and plays it in one tap.\n\n"
        "INTERESTED? SWIPE RIGHT. NOT YOUR TYPE? SWIPE LEFT.\n"
        "One big card at a time. Swipe right for want to see it, left for no thanks, double tap if you have seen it. Every swipe teaches it what to show next.\n\n"
        "FIND IT FAST\n"
        "Browse true crime, sci-fi, comedy, heists, anime and dozens more, each with its own kinds. Or search a title, an actor, or what it's about.\n\n"
        "PICKED FOR YOU\n"
        "Rate what you've seen, from -10 to 10. Your picks get sharper every time.\n\n"
        "KNOW THE COST\n"
        "Every poster says FREE, + (needs an add-on channel) or NOT YOURS.\n\n"
        "YOUR LIST\n"
        "Watch later, Seen it, Passed. It lives on your phone and in your own iCloud, so a new phone or an iPad gets it back. No account.\n\n"
        "SEND A TITLE\n"
        "Your friend gets a page that says what you think they'll like and where it streams, with one tap to open it.\n\n"
        "LEAVING SOON\n"
        "Add a free Movie of the Night key (optional) and see what's about to leave your services, and what each one is pushing right now.\n\n"
        "No accounts. No ads. No trackers.\n\n"
        "Movie and TV info from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Where to watch from JustWatch. "
        "Streaming availability by Movie of the Night."),
    'promotionalText': "One tap play on the services you pay for. Interested? Swipe right. Not your type? Swipe left. Better than any database: it knows what you can watch.",
    'keywords': 'movies,shows,streaming,watchlist,tracker,where to watch,what to watch,recommendations,seen,list',
    'supportUrl': 'https://what-to-watch.kriskoivisto.com/support.html',
    'privacyPolicyUrl': 'https://what-to-watch.kriskoivisto.com/privacy.html',
    'whatsNew': "One big card at a time: swipe left for no thanks, right for want to see it, double tap if you've seen it. Every change has an Undo.\nTap a streaming service on any title to open it there.\nNew Home button, light and dark mode, a cleaner top bar, and a short tutorial the first few times you open the app.",
    'copyright': '2026 Kris Koivisto',
}
REVIEW_NOTES = (
    "What Should I Watch? helps people who pay for several streaming services find something to watch tonight. No sign-in, no account, no demo credentials: open the app and it works.\n\n"
    "Version 1.0.1: swipe cards (left no thanks, right want to see it, double tap or hold for seen it), a Home button, light and dark mode, and a Watch now button on each title that opens the streaming app. "
    "A short tutorial shows over the first card the first three times the app opens; tap anywhere to close it.\n\n"
    "Where to test: Settings, tick a few streaming services, then Find shows only titles on them. Open any title to see where it streams and tap Watch now. Your list is under My list.\n\n"
    "External services: TMDB (titles, posters, plots, cast, ratings; streaming availability from JustWatch via TMDB). Movie of the Night (links into streaming apps, and optional Leaving soon / Top lists with the user's own key): "
    "the app asks our own web function for a title's streaming links; it sends only the title number and country and keeps no record of who asked. iCloud key-value storage holds the user's own list, ratings and settings under their own Apple ID. "
    "Netlify hosts the Support page, Privacy page and the page a friend opens when a title is shared. Not used: advertising, analytics or tracking SDKs, sign-in services, payments, AI.\n\n"
    "Regions: works everywhere; Settings has a Country picker (default United States). Posters, backdrops, cast photos and service logos come from TMDB under its API terms and are credited in Settings and in the description. "
    "The app plays no video and hosts no copyrighted media; it lists titles and links out to the streaming apps. No in-app purchases: free, no subscription, no ads.")
# Honest answers for a catalog of movie and TV posters, plots and where-to-watch (adult titles are filtered out at TMDB).
MILD = 'INFREQUENT_OR_MILD'
AGE = {'advertising': False, 'gambling': False, 'healthOrWellnessTopics': False, 'lootBox': False, 'messagingAndChat': False,
       'parentalControls': False, 'ageAssurance': False, 'socialMedia': False, 'sharedLocation': False, 'datingAndRelationships': False,
       'unrestrictedWebAccess': False, 'userGeneratedContent': False,
       'contests': 'NONE', 'gamblingSimulated': 'NONE', 'medicalOrTreatmentInformation': 'NONE', 'profanityOrCrudeHumor': 'NONE',
       'sexualContentGraphicAndNudity': 'NONE', 'violenceRealisticProlongedGraphicOrSadistic': 'NONE',
       'alcoholTobaccoOrDrugUseOrReferences': MILD, 'gunsOrOtherWeapons': MILD, 'horrorOrFearThemes': MILD, 'matureOrSuggestiveThemes': MILD,
       'sexualContentOrNudity': MILD, 'violenceCartoonOrFantasy': MILD, 'violenceRealistic': MILD}
SHOTS = {'APP_IPHONE_67': 'iphone-6.9', 'APP_IPAD_PRO_3GEN_129': 'ipad-13'}
EDITABLE = {'PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'}

def _state(v):
    a = v['attributes']
    return a.get('appVersionState') or a.get('appStoreState')

def _put_asset(path, ops):
    import urllib.request as ur
    data = open(path, 'rb').read()
    for op in ops:
        chunk = data[op['offset']:op['offset'] + op['length']]
        req = ur.Request(op['url'], method=op['method'], data=chunk, headers={h['name']: h['value'] for h in op.get('requestHeaders', [])})
        with ur.urlopen(req, timeout=120) as r: r.read()

def _screens(loc_id, here):
    import glob, hashlib
    sets = call('GET', 'appStoreVersionLocalizations/%s/appScreenshotSets?limit=50' % loc_id)['data']
    for dtype, prefix in SHOTS.items():
        files = sorted(glob.glob(os.path.join(here, 'store', 'screenshots', prefix + '-*.png')))
        if not files: print('No pictures for', dtype); continue
        st = next((x for x in sets if x['attributes'].get('screenshotDisplayType') == dtype), None)
        if not st:
            r = call('POST', 'appScreenshotSets', {'data': {'type': 'appScreenshotSets', 'attributes': {'screenshotDisplayType': dtype},
                     'relationships': {'appStoreVersionLocalization': {'data': {'type': 'appStoreVersionLocalizations', 'id': loc_id}}}}}, soft=True)
            if r is None: _summary('- ⚠️ Could not make the %s screenshot set' % dtype); continue
            st = r['data']
        have = call('GET', 'appScreenshotSets/%s/appScreenshots?limit=20' % st['id'])['data']
        have_sums = {h['attributes'].get('fileName'): h['attributes'].get('sourceFileChecksum') for h in have}
        if all(have_sums.get(os.path.basename(f)) == hashlib.md5(open(f, 'rb').read()).hexdigest() for f in files) and len(have) == len(files):
            print(dtype, 'already has its', len(files), 'pictures'); continue
        for h in have:  # replace the lot so the order is right
            call('DELETE', 'appScreenshots/' + h['id'], soft=True)
        for f in files:
            size = os.path.getsize(f)
            r = call('POST', 'appScreenshots', {'data': {'type': 'appScreenshots', 'attributes': {'fileName': os.path.basename(f), 'fileSize': size},
                     'relationships': {'appScreenshotSet': {'data': {'type': 'appScreenshotSets', 'id': st['id']}}}}}, soft=True)
            if r is None: _summary('- ⚠️ Apple refused %s for %s' % (os.path.basename(f), dtype)); break
            sid = r['data']['id']
            _put_asset(f, r['data']['attributes']['uploadOperations'])
            md5 = hashlib.md5(open(f, 'rb').read()).hexdigest()
            call('PATCH', 'appScreenshots/' + sid, {'data': {'type': 'appScreenshots', 'id': sid, 'attributes': {'uploaded': True, 'sourceFileChecksum': md5}}})
            print('Uploaded', os.path.basename(f), 'as', dtype)
        # Apple checks each picture after upload (size, format). Wait for the verdict so a bad one shows up here, not at submit.
        import time
        for _ in range(30):
            now = call('GET', 'appScreenshotSets/%s/appScreenshots?limit=20' % st['id'])['data']
            states = [(h['attributes'].get('fileName'), (h['attributes'].get('assetDeliveryState') or {}).get('state')) for h in now]
            if all(x[1] in ('COMPLETE', 'FAILED') for x in states): break
            time.sleep(4)
        print(dtype, 'picture states:', states)
        for h in now:
            ds = h['attributes'].get('assetDeliveryState') or {}
            if ds.get('state') == 'FAILED': _summary('- ⚠️ Apple rejected %s: %s' % (h['attributes'].get('fileName'), ds.get('errors')))

def store(bundle):
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    app_id = _app_id(bundle)
    missing = []
    app = call('GET', 'apps/%s' % app_id)['data']['attributes']
    print('App in App Store Connect: name=%r id=%s' % (app.get('name'), app_id))
    print('App page: https://appstoreconnect.apple.com/apps/%s/distribution/ios/version/inflight' % app_id)
    print('App Privacy page: https://appstoreconnect.apple.com/apps/%s/distribution/privacy' % app_id)
    vs = call('GET', 'apps/%s/appStoreVersions?limit=20' % app_id)['data']
    print('Versions:', [(v['attributes'].get('versionString'), _state(v)) for v in vs])
    v = next((x for x in vs if _state(x) in EDITABLE and x['attributes'].get('platform') == 'IOS'), None)
    if not v:
        v = call('POST', 'appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': os.environ.get('STORE_VERSION', '1.0'),
                 'copyright': LISTING['copyright'], 'releaseType': 'AFTER_APPROVAL'}, 'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}}}}})['data']
        print('Made version', v['attributes'].get('versionString'))
    vid = v['id']
    call('PATCH', 'appStoreVersions/' + vid, {'data': {'type': 'appStoreVersions', 'id': vid, 'attributes': {'copyright': LISTING['copyright'], 'releaseType': 'AFTER_APPROVAL'}}}, soft=True)

    loc = {k: LISTING[k] for k in ('description', 'promotionalText', 'keywords', 'supportUrl')}
    _v = os.environ.get('STORE_VERSION', '1.0')
    if _v != '1.0': loc['whatsNew'] = WHATS_NEW.get(_v, LISTING['whatsNew'])  # a first release can't have one; an update needs one
    locs = call('GET', 'appStoreVersions/%s/appStoreVersionLocalizations' % vid)['data']
    en = next((l for l in locs if l['attributes'].get('locale') == 'en-US'), None)
    if en:
        call('PATCH', 'appStoreVersionLocalizations/' + en['id'], {'data': {'type': 'appStoreVersionLocalizations', 'id': en['id'], 'attributes': loc}})
    else:
        en = call('POST', 'appStoreVersionLocalizations', {'data': {'type': 'appStoreVersionLocalizations', 'attributes': dict(loc, locale='en-US'),
                 'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': vid}}}}})['data']
    print('Listing text set')
    _screens(en['id'], here)

    # App info: name, subtitle, privacy URL, category.
    infos = call('GET', 'apps/%s/appInfos' % app_id)['data']
    info = next((i for i in infos if (i['attributes'].get('appStoreState') or i['attributes'].get('state')) in EDITABLE), infos[0] if infos else None)
    if info:
        il = call('GET', 'appInfos/%s/appInfoLocalizations' % info['id'])['data']
        ien = next((l for l in il if l['attributes'].get('locale') == 'en-US'), None)
        a = {'name': LISTING['name'], 'subtitle': LISTING['subtitle'], 'privacyPolicyUrl': LISTING['privacyPolicyUrl']}
        if ien:
            r = call('PATCH', 'appInfoLocalizations/' + ien['id'], {'data': {'type': 'appInfoLocalizations', 'id': ien['id'], 'attributes': a}}, soft=True)
            if r is None: missing.append('app name %r (Apple refused it, see log: it may be taken)' % LISTING['name'])
            else: print('Check: app name in App Store Connect now =', repr(r['data']['attributes'].get('name')))
        else: call('POST', 'appInfoLocalizations', {'data': {'type': 'appInfoLocalizations', 'attributes': dict(a, locale='en-US'),
                   'relationships': {'appInfo': {'data': {'type': 'appInfos', 'id': info['id']}}}}}, soft=True)
        call('PATCH', 'appInfos/' + info['id'], {'data': {'type': 'appInfos', 'id': info['id'], 'relationships': {'primaryCategory': {'data': {'type': 'appCategories', 'id': 'ENTERTAINMENT'}}}}}, soft=True)
        print('App info set (name, subtitle, privacy URL, category Entertainment)')
        age = _one('appInfos/%s/ageRatingDeclaration' % info['id'])
        if age:
            r = call('PATCH', 'ageRatingDeclarations/' + age['id'], {'data': {'type': 'ageRatingDeclarations', 'id': age['id'], 'attributes': AGE}}, soft=True)
            if r is None: missing.append('age rating (Apple refused the answers, see log)')
            else: print('Age rating answers set:', json.dumps({k: v for k, v in r['data']['attributes'].items() if v not in (None, False, 'NONE')}, sort_keys=True))
        else: missing.append('age rating')
    else:
        missing.append('app info')

    # Build.
    b = _one('builds?' + urllib.parse.urlencode({'filter[app]': app_id, 'sort': '-uploadedDate', 'limit': 1}))
    if b and b['attributes'].get('processingState') == 'VALID':
        call('PATCH', 'appStoreVersions/%s/relationships/build' % vid, {'data': {'type': 'builds', 'id': b['id']}})
        print('Build', b['attributes'].get('version'), 'attached')
    else: missing.append('a processed build')

    # Notes for the reviewer. The contact (name, phone, email) is typed in App Store Connect, never kept here.
    rd = _one('appStoreVersions/%s/appStoreReviewDetail' % vid)
    a = {'notes': REVIEW_NOTES, 'demoAccountRequired': False}
    if rd: call('PATCH', 'appStoreReviewDetails/' + rd['id'], {'data': {'type': 'appStoreReviewDetails', 'id': rd['id'], 'attributes': a}}, soft=True)
    # (Apple won't make the record without the contact, so until it is typed in App Store Connect the notes wait.)
    if not rd or not all((rd['attributes'].get(k) or '').strip() for k in ('contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail')):
        missing.append('App Review contact (name, phone, email)')

    # Content rights: the app shows TMDB posters and plots (licensed through their API, credited in the listing and in Settings).
    call('PATCH', 'apps/' + app_id, {'data': {'type': 'apps', 'id': app_id, 'attributes': {'contentRightsDeclaration': 'USES_THIRD_PARTY_CONTENT'}}}, soft=True)
    print('Content rights: uses third-party content (TMDB), declared')

    # Price: Free. The schedule can exist with no price in it, which App Store Connect still calls "choose a price tier".
    price = _one('apps/%s/appPriceSchedule' % app_id)
    has_price = bool(price and _one('appPriceSchedules/%s/manualPrices' % price['id']))
    if not has_price:
        pts = call('GET', 'apps/%s/appPricePoints?filter[territory]=USA&limit=200' % app_id, soft=True) or {}
        free = next((x for x in pts.get('data', []) if float(x['attributes'].get('customerPrice') or 1) == 0), None)
        if free:
            made = call('POST', 'appPriceSchedules', {
                'data': {'type': 'appPriceSchedules', 'relationships': {
                    'app': {'data': {'type': 'apps', 'id': app_id}},
                    'baseTerritory': {'data': {'type': 'territories', 'id': 'USA'}},
                    'manualPrices': {'data': [{'type': 'appPrices', 'id': '${free}'}]}}},
                'included': [{'type': 'appPrices', 'id': '${free}', 'attributes': {'startDate': None},
                              'relationships': {'appPricePoint': {'data': {'type': 'appPricePoints', 'id': free['id']}}}}]}, soft=True)
            print('Price set to Free' if made is not None else 'Could not set the price')
            has_price = made is not None
    else:
        print('Price already set')
    sched = _one('apps/%s/appPriceSchedule' % app_id)
    mp = (call('GET', 'appPriceSchedules/%s/manualPrices' % sched['id'], soft=True) or {}).get('data', []) if sched else []
    print('Check: price schedule exists=%s, prices in it=%d' % (bool(sched), len(mp)))
    print('Check: content rights =', call('GET', 'apps/' + app_id)['data']['attributes'].get('contentRightsDeclaration'))
    if not (sched and mp): missing.append('price (Free)')
    shots = {}
    locs = call('GET', 'appStoreVersions/%s/appStoreVersionLocalizations' % vid)['data']
    for st in call('GET', 'appStoreVersionLocalizations/%s/appScreenshotSets?limit=50' % locs[0]['id'])['data']:
        shots[st['attributes'].get('screenshotDisplayType')] = len(call('GET', 'appScreenshotSets/%s/appScreenshots?limit=20' % st['id'])['data'])
    print('Screenshots in place:', shots)
    if shots.get('APP_IPHONE_67', 0) < 1: missing.append('iPhone screenshots')
    if shots.get('APP_IPAD_PRO_3GEN_129', 0) < 1: missing.append('iPad screenshots')
    missing.append('App Privacy answers (App Store Connect only)')
    _summary('### Store listing filled in for version %s.\n\nStill missing: %s' % (v['attributes'].get('versionString'), '; '.join(missing)))
    if os.environ.get('SUBMIT', '').lower() == 'yes':
        left = [m for m in missing if not m.startswith('App Privacy')]
        if left:
            _summary('### Not submitted: %s' % '; '.join(left)); raise SystemExit(2)
        submit(app_id, vid)

def status(bundle):
    app_id = _app_id(bundle)
    vs = call('GET', 'apps/%s/appStoreVersions?limit=20' % app_id)['data']
    for v in vs:
        a = v['attributes']
        print('Version %s: state=%s release=%s created=%s' % (a.get('versionString'), _state(v), a.get('releaseType'), a.get('createdDate')))
        b = call('GET', 'appStoreVersions/%s/build' % v['id'], soft=True)
        if b and b.get('data'): print('  build attached:', b['data']['attributes'].get('version'), b['data']['attributes'].get('processingState'))
        rd = call('GET', 'appStoreVersions/%s/appStoreReviewDetail' % v['id'], soft=True)
        if rd and rd.get('data'): print('  review contact set:', all((rd['data']['attributes'].get(k) or '').strip() for k in ('contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail')))
    for sub in call('GET', 'apps/%s/reviewSubmissions?limit=20' % app_id)['data']:
        a = sub['attributes']
        print('Submission %s: state=%s submitted=%s platform=%s' % (sub['id'], a.get('state'), a.get('submittedDate'), a.get('platform')))
        for it in call('GET', 'reviewSubmissions/%s/items?limit=20' % sub['id'], soft=True).get('data', []):
            print('  item', it['id'], json.dumps(it['attributes']))
        print('  raw:', json.dumps(a))

def avail(bundle):
    """Why is an approved app not on the store yet? Read only: territories it is available in, the price schedule, the app record."""
    app_id = _app_id(bundle)
    a = call('GET', 'apps/%s' % app_id)['data']['attributes']
    print('App record:', json.dumps({k: a.get(k) for k in ('name', 'bundleId', 'sku', 'primaryLocale', 'contentRightsDeclaration', 'isOrEverWasMadeForKids')}))
    av = call('GET', 'apps/%s/appAvailabilityV2' % app_id, soft=True)
    av_id = av['data']['id'] if av else app_id
    if av is None:
        print('Availability: no record (Apple refused the read, see the line above).')
    else:
        print('Availability attributes:', json.dumps(av['data']['attributes']))
        ta = call('GET', 'v2/appAvailabilities/%s/territoryAvailabilities?limit=200&include=territory' % av_id, soft=True)
        inc = (ta or {}).get('data', [])
        on = [i for i in inc if i['attributes'].get('available')]
        print('Territories listed: %d, available: %d' % (len(inc), len(on)))
        for i in inc:
            if 'USA' in json.dumps(i):
                print('  USA:', json.dumps(i['attributes']), json.dumps(i.get('id')))
        for i in inc[:5]: print('  sample', json.dumps(i['attributes']))
    ps = call('GET', 'apps/%s/appPriceSchedule' % app_id, soft=True)
    print('Price schedule:', 'set' if ps and ps.get('data') else 'NONE')
    mp = call('GET', 'appPriceSchedules/%s/manualPrices?include=appPricePoint&limit=10' % app_id, soft=True)
    if mp:
        print('Manual prices: %d' % len(mp.get('data', [])))
        for p in mp.get('data', [])[:5]: print('  ', json.dumps(p['attributes']))
        for p in mp.get('included', [])[:3]: print('  point', json.dumps(p['attributes']))

def setavail(bundle):
    app_id = _app_id(bundle)
    have = call('GET', 'apps/%s/appAvailabilityV2' % app_id, soft=True)
    if have:
        print('Availability record already exists, not touching it:', json.dumps(have['data']['attributes'])); return
    terr = []
    url = 'territories?limit=200'
    r = call('GET', url)
    terr = [t['id'] for t in r['data']]
    print('Apple lists %d territories' % len(terr))
    ids = terr   # Apple wants every territory listed; mainland China is listed as not available
    off = {'CHN'}
    body = {'data': {'type': 'appAvailabilities', 'attributes': {'availableInNewTerritories': True},
            'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}},
                              'territoryAvailabilities': {'data': [{'type': 'territoryAvailabilities', 'id': '${%s}' % t} for t in ids]}}},
            'included': [{'type': 'territoryAvailabilities', 'id': '${%s}' % t, 'attributes': {'available': t not in off},
                          'relationships': {'territory': {'data': {'type': 'territories', 'id': t}}}} for t in ids]}
    out = call('POST', 'v2/appAvailabilities', body, soft=True)
    if out is None:
        _summary('### Apple did not accept the availability. The reason is in the log.'); raise SystemExit(2)
    print('Created availability:', json.dumps(out['data']['attributes']), 'for %d territories' % len(ids))
    _summary('### On sale in %d territories (all but mainland China).' % (len(ids) - len(off & set(ids))))

def submit(app_id, vid):
    """Send the version to App Review. Only runs when asked (SUBMIT=yes). Apple's own checks (like the App Privacy answers) can still refuse it."""
    subs = call('GET', 'apps/%s/reviewSubmissions?limit=20' % app_id)['data']
    sub = next((x for x in subs if x['attributes'].get('state') == 'READY_FOR_REVIEW'), None)
    if not sub:
        sub = call('POST', 'reviewSubmissions', {'data': {'type': 'reviewSubmissions', 'attributes': {'platform': 'IOS'},
                   'relationships': {'app': {'data': {'type': 'apps', 'id': app_id}}}}})['data']
    items = call('GET', 'reviewSubmissions/%s/items?limit=20' % sub['id'])['data']
    if not items:
        call('POST', 'reviewSubmissionItems', {'data': {'type': 'reviewSubmissionItems', 'relationships': {
            'reviewSubmission': {'data': {'type': 'reviewSubmissions', 'id': sub['id']}},
            'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': vid}}}}})
    r = call('PATCH', 'reviewSubmissions/' + sub['id'], {'data': {'type': 'reviewSubmissions', 'id': sub['id'], 'attributes': {'submitted': True}}}, soft=True)
    if r is None:
        _summary('### Apple did not accept the submission. The reason is in the log.'); raise SystemExit(2)
    _summary('### Submitted to App Review. State: %s' % r['data']['attributes'].get('state'))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'team': team(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'Ouch')
    elif cmd == 'app': app(sys.argv[2])
    elif cmd == 'cap': cap(sys.argv[2], sys.argv[3])
    elif cmd == 'group': group(sys.argv[2], sys.argv[3])
    elif cmd == 'prune': prune(sys.argv[2])
    elif cmd == 'mac': mac(sys.argv[2])
    elif cmd == 'beta': beta(sys.argv[2])
    elif cmd == 'store': store(sys.argv[2])
    elif cmd == 'status': status(sys.argv[2])
    elif cmd == 'avail': avail(sys.argv[2])
    elif cmd == 'setavail': setavail(sys.argv[2])
