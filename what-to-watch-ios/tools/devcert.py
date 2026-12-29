#!/usr/bin/env python3
"""One Apple Development certificate for every app's cloud build, used again each time. The same file in every app repo.

Before this, each build let Xcode make a new certificate and revoked the last one, and Apple emailed Kris
"Your Certificate Has Been Revoked" every time.

How: the signing key is worked out from the App Store Connect key, so every repo with the same ASC_KEY gets the same
signing key and nothing secret is stored anywhere. Apple keeps the certificate; this finds the one that matches the key,
or makes it once a year when it has run out. Then it goes in a keychain where Xcode picks it up.

  devcert.py            get the certificate and put it in a keychain (macOS)
  devcert.py --list     print the development certificates Apple has, nothing else

It never stops a build. If something goes wrong it says so, and Xcode makes its own certificate the way it used to.
Needs what asc.py needs: ASC_KEY_ID, ASC_ISSUER_ID and the key file at ASC_KEY_PATH.
"""
import base64, datetime, hashlib, hmac, json, math, os, secrets, subprocess, sys, tempfile, urllib.error, urllib.request
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
import asc

MAC_SERIAL = '349E0F07A3F2B42C5877E923F99299E1'  # Kris's Mac. Never revoked here.
LABEL = b'kriskoivisto cloud build development key v1'  # change this and every app gets a new certificate

def signing_key():
    """The same RSA key every time for the same App Store Connect key. Do not change the steps: that changes the key."""
    pem = serialization.load_pem_private_key(open(os.environ['ASC_KEY_PATH'], 'rb').read(), None)
    seed = hmac.new(LABEL, pem.private_numbers().private_value.to_bytes(32, 'big'), hashlib.sha512).digest()
    n = 0
    def draw(size):
        nonlocal n
        out = b''
        while len(out) < size:
            out += hmac.new(seed, n.to_bytes(8, 'big'), hashlib.sha512).digest(); n += 1
        return int.from_bytes(out[:size], 'big')
    small = [x for x in range(3, 2000, 2) if all(x % y for y in range(3, int(x ** .5) + 1, 2))]
    def is_prime(p):
        if any(p % s == 0 for s in small): return False
        d, r = p - 1, 0
        while d % 2 == 0: d //= 2; r += 1
        for _ in range(40):
            x = pow(draw(128) % (p - 3) + 2, d, p)
            if x in (1, p - 1): continue
            for _ in range(r - 1):
                x = x * x % p
                if x == p - 1: break
            else: return False
        return True
    def prime():
        while True:
            p = draw(128) | (3 << 1022) | 1
            if math.gcd(p - 1, 65537) == 1 and is_prime(p): return p
    p, q = prime(), prime()
    if p < q: p, q = q, p
    d = pow(65537, -1, math.lcm(p - 1, q - 1))
    return rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p), rsa.RSAPublicNumbers(65537, p * q)).private_key()

def call(method, path, body=None):
    """None when Apple says no, with the reason in the log."""
    req = urllib.request.Request(asc.API + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + asc.token(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: raw = r.read(); return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        print('Apple said %s: %s' % (e.code, e.read().decode()[:400])); return None

def dev_certs():
    r = call('GET', 'certificates?limit=200')
    if r is None: raise RuntimeError('Apple would not list the certificates')
    certs = r['data']
    return [c for c in certs if c['attributes'].get('certificateType') in ('DEVELOPMENT', 'IOS_DEVELOPMENT')]

def parsed(c):
    return x509.load_der_x509_certificate(base64.b64decode(c['attributes']['certificateContent']))

def mine(key, certs):
    """The live certificate for our key with the most time left. A month early counts as run out."""
    want = key.public_key().public_numbers(); soon = (datetime.date.today() + datetime.timedelta(days=30)).isoformat(); found = []
    for c in certs:
        if not c['attributes'].get('certificateContent'): continue
        ends = c['attributes'].get('expirationDate') or ''
        if ends > soon and parsed(c).public_key().public_numbers() == want: found.append((ends, c['id'], c))
    return max(found)[2] if found else None

def make(key):
    csr = x509.CertificateSigningRequestBuilder().subject_name(x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, 'Cloud builds'), x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'Kris Koivisto'),
        x509.NameAttribute(NameOID.COUNTRY_NAME, 'US')])).sign(key, hashes.SHA256())
    r = call('POST', 'certificates', {'data': {'type': 'certificates', 'attributes': {
        'certificateType': 'DEVELOPMENT', 'csrContent': csr.public_bytes(serialization.Encoding.PEM).decode()}}})
    return r and r['data']

def clear_leftovers(key):
    """Only when there is no room: revoke certificates that are not Kris's Mac and not ours. Each one sends Kris an email."""
    want = key.public_key().public_numbers(); gone = 0
    for c in dev_certs():
        if (c['attributes'].get('serialNumber') or '').upper().lstrip('0') == MAC_SERIAL: continue
        if c['attributes'].get('certificateContent') and parsed(c).public_key().public_numbers() == want: continue
        if call('DELETE', 'certificates/%s' % c['id']) is not None: gone += 1
    print('Revoked %d leftover development certificate(s)' % gone)

def install(key, cert):
    run = lambda *a: subprocess.run(a, check=True, stdout=subprocess.DEVNULL)
    kc = os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'devcert.keychain-db'); kcpass, p12pass = secrets.token_hex(16), secrets.token_hex(16)
    with tempfile.TemporaryDirectory() as d:
        k, c, p = (os.path.join(d, f) for f in ('k.pem', 'c.pem', 'c.p12'))
        with open(k, 'wb') as f: f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()))
        with open(c, 'wb') as f: f.write(cert.public_bytes(serialization.Encoding.PEM))
        run('/usr/bin/openssl', 'pkcs12', '-export', '-inkey', k, '-in', c, '-out', p, '-passout', 'pass:' + p12pass)
        run('security', 'create-keychain', '-p', kcpass, kc)
        run('security', 'set-keychain-settings', '-lut', '7200', kc)
        run('security', 'unlock-keychain', '-p', kcpass, kc)
        run('security', 'import', p, '-k', kc, '-P', p12pass, '-T', '/usr/bin/codesign', '-T', '/usr/bin/security', '-T', '/usr/bin/xcodebuild')
        run('security', 'set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', kcpass, kc)
    before = subprocess.run(['security', 'list-keychains', '-d', 'user'], check=True, capture_output=True, text=True).stdout.replace('"', '').split()
    run('security', 'list-keychains', '-d', 'user', '-s', kc, *before)
    if 'Apple Development' not in subprocess.run(['security', 'find-identity', '-v', '-p', 'codesigning', kc], capture_output=True, text=True).stdout:
        raise RuntimeError('the certificate is in the keychain but macOS does not count it as valid')

def show(certs, ours=None):
    for c in certs:
        a = c['attributes']; serial = (a.get('serialNumber') or '').upper().lstrip('0')
        who = "Kris's Mac" if serial == MAC_SERIAL else 'shared by the cloud builds' if ours and c['id'] == ours['id'] else 'other'
        print('  development certificate ...%s, runs out %s: %s' % (serial[-6:], (a.get('expirationDate') or '')[:10], who))

def main():
    key = None
    try:
        key = signing_key(); certs = dev_certs(); cert = mine(key, certs)
        if '--list' in sys.argv: print('%d development certificate(s)' % len(certs)); return show(certs, cert)
        made = not cert
        if made:
            cert = make(key)
            if not cert: clear_leftovers(key); cert = make(key)
            if not cert: raise RuntimeError('Apple would not make a certificate')
        install(key, parsed(cert))
        line = '%s the shared development certificate ...%s, good until %s. Nothing revoked.' % ('Made' if made else 'Used', cert['attributes']['serialNumber'][-6:], cert['attributes']['expirationDate'][:10])
        print(line)
        if os.environ.get('GITHUB_STEP_SUMMARY'): open(os.environ['GITHUB_STEP_SUMMARY'], 'a').write(line + '\n')
    except (Exception, SystemExit) as e:
        print('::warning::Shared signing certificate not used (%s: %s). Xcode will make its own for this build.' % (type(e).__name__, e))
        if '--list' in sys.argv or not key: return
        try: clear_leftovers(key)
        except (Exception, SystemExit) as e2: print('::warning::Could not make room for it: %s' % e2)

if __name__ == '__main__': main()
