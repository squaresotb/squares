# One-time Cloudflare setup for squaresontheblock.com: HTTPS settings, DNSSEC, mail DNS for SimpleLogin, and
# Cloudflare Web Analytics off. Safe to run again: it skips records that already exist. Prints no secrets.
# Usage: python3 ops/cf-setup.py
import json, os, urllib.request

TOKEN = open(os.path.expanduser('~/.cloudflare/squares-api-token.txt')).read().strip()
ZONE = '22157e4089fae94defbb22b86b2b6185'
DOMAIN = 'squaresontheblock.com'
API = 'https://api.cloudflare.com/client/v4'


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        return json.load(e)


def show(label, d, pick=lambda r: ''):
    if d.get('success'):
        print(f'OK      {label} {pick(d.get("result"))}')
    else:
        print(f'REFUSED {label} {[(e.get("code"), e.get("message")) for e in d.get("errors", [])]}')


for setting, value in (('always_use_https', 'on'), ('min_tls_version', '1.2'), ('ssl', 'strict')):
    show(f'setting {setting}', call('PATCH', f'/zones/{ZONE}/settings/{setting}', {'value': value}), lambda r: r['value'])

show('dnssec', call('PATCH', f'/zones/{ZONE}/dnssec', {'status': 'active'}), lambda r: r['status'])

# Mail: SimpleLogin custom domain, the same records as the other SimpleLogin domains. CNAMEs must not be proxied.
records = [
    {'type': 'MX', 'name': DOMAIN, 'content': 'mx1.simplelogin.co', 'priority': 10},
    {'type': 'MX', 'name': DOMAIN, 'content': 'mx2.simplelogin.co', 'priority': 20},
    {'type': 'TXT', 'name': DOMAIN, 'content': '"v=spf1 include:simplelogin.co -all"'},
    {'type': 'TXT', 'name': DOMAIN, 'content': '"sl-verification=ycwwgblminzzqpeheuwmzurydjjout"'},  # SimpleLogin ownership
    {'type': 'TXT', 'name': '_dmarc.' + DOMAIN, 'content': '"v=DMARC1; p=reject; adkim=s; aspf=s;"'},
] + [
    {'type': 'CNAME', 'name': f'{k}._domainkey.{DOMAIN}', 'content': f'{k}._domainkey.simplelogin.co', 'proxied': False}
    for k in ('dkim', 'dkim02', 'dkim03')
]
have = {(r['type'], r['name'], r['content'].strip('"')) for r in call('GET', f'/zones/{ZONE}/dns_records?per_page=200')['result']}
for rec in records:
    key = (rec['type'], rec['name'], rec['content'].strip('"'))
    if key in have:
        print(f'exists  {rec["type"]} {rec["name"]}')
        continue
    show(f'dns {rec["type"]} {rec["name"]} -> {rec["content"]}', call('POST', f'/zones/{ZONE}/dns_records', {**rec, 'ttl': 1}))

before = call('GET', f'/zones/{ZONE}/settings/rum')
show('web analytics (rum) before', before, lambda r: r.get('value'))
show('web analytics (rum) off', call('PATCH', f'/zones/{ZONE}/settings/rum', {'value': 'off'}), lambda r: r.get('value'))

# HSTS and nosniff, once the site serves: six months, this name only, no preload.
show('setting security_header', call('PATCH', f'/zones/{ZONE}/settings/security_header', {'value': {'strict_transport_security': {
    'enabled': True, 'max_age': 15552000, 'include_subdomains': False, 'preload': False, 'nosniff': True}}}),
    lambda r: r['value']['strict_transport_security']['max_age'])

# www is a second custom domain of the site's Worker, which redirects it to the bare name (site/worker/index.ts):
# this token may not write redirect rules.
