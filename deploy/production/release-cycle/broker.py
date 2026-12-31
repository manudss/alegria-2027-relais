#!/usr/bin/python3 -I
"""Restricted new-slot production broker. Host startup and Caddy integration are explicit."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import tempfile
import time

REPO = 'ghcr.io/manudss/intranet-allegria-2027-vps-production'
URL = 'https://github.com/manudss/intranet-allegria-2027/actions/runs/'
SHA = r'[0-9a-f]{40}'
DIGEST = r'sha256:[0-9a-f]{64}'
ID = r'[1-9][0-9]+'
PORTS = {'a': 18090, 'b': 18091}
PROJECTS = {'a': 'alegria-production-neon', 'b': 'alegria-production-neon-b'}
HOSTS = {'intranet.alegria2027.fr': '', 'site.alegria2027.fr': '/site', 'm.alegria2027.fr': '/m'}
STATE_DIR = Path('/opt/alegria-production-neon/release-cycle')
EDGE_FILE = Path('/etc/caddy/alegria-production-neon.caddy')
MAIN_CADDY = Path('/etc/caddy/Caddyfile')


class Refused(Exception):
    pass


def require(ok, reason):
    if not ok:
        raise Refused(reason)


def matches(value, regex):
    return isinstance(value, str) and bool(re.fullmatch(regex, value))


def trusted_file(path, mode):
    record = path.lstat()
    require(stat.S_ISREG(record.st_mode) and record.st_uid == 0 and stat.S_IMODE(record.st_mode) == mode,
            'unexpected host file owner, type or permissions')
    return path


def safe_json(raw):
    def strict(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), 'duplicate JSON property')
        return result
    return json.loads(raw, object_pairs_hook=strict)


def atomic(path, data, mode):
    fd, tmp = tempfile.mkstemp(prefix=f'.{path.name}.', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as target:
            os.fchmod(target.fileno(), mode)
            target.write(data)
            target.flush()
            os.fsync(target.fileno())
        os.replace(tmp, path)
        dfd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(dfd)
        finally:
            os.close(dfd)
    finally:
        Path(tmp).unlink(missing_ok=True)


def validate_release(release):
    require(isinstance(release, dict) and set(release) == {
        'version', 'branch', 'sha', 'publication_run', 'ci_run', 'runtime_digest', 'migration_digest'
    }, 'invalid publication schema')
    require(release['version'] == 1 and release['branch'] == 'prod' and matches(release['sha'], SHA)
            and all(matches(release[k], ID) for k in ('publication_run', 'ci_run'))
            and all(matches(release[k], DIGEST) for k in ('runtime_digest', 'migration_digest'))
            and release['runtime_digest'] != release['migration_digest'], 'invalid publication receipt')


def validate_request(request):
    require(isinstance(request, dict) and set(request) == {
        'version', 'operation', 'expected_active', 'rollback_to', 'migration_policy', 'migration_evidence',
        'operation_run', 'attempt', 'release', 'replace_rollback'
    }, 'invalid request schema')
    require(request['version'] == 1 and matches(request['operation_run'], ID)
            and matches(request['attempt'], r'[1-9][0-9]*'), 'invalid operation receipt')
    require(type(request['replace_rollback']) is bool and (not request['replace_rollback'] or request['operation'] == 'prepare'),
            'invalid previous-slot replacement confirmation')
    op = request['operation']
    require(op in ('status', 'probe', 'prepare', 'validate', 'activate', 'rollback'), 'unsupported operation')
    expected = request['expected_active']
    backup = request['rollback_to']
    policy = request['migration_policy']
    evidence = request['migration_evidence']
    receipt = request['release']
    if op in ('status', 'probe'):
        require(expected == backup == '' and receipt is None, 'status does not change state')
    else:
        require(expected == 'none' or matches(expected, SHA), 'expected live revision required')
        if op == 'rollback':
            require(receipt is None and expected != 'none' and backup != expected and
                    (backup == 'none' or matches(backup, SHA)), 'explicit different rollback target required')
        else:
            require(backup == '', 'unexpected rollback target')
            validate_release(receipt)
    if op == 'prepare' and policy == 'expand-only':
        require(expected != 'none' and evidence == URL + receipt['publication_run'],
                'expand requires rehearsal evidence and a proven active release')
    else:
        require(policy == 'no-pending' and evidence == '', 'unexpected migration policy')
    return op


def edge_bytes(slot):
    if slot is None:
        return b'# Alegria production Neon: no public routes\n'
    require(slot in PORTS, 'unexpected edge slot')
    output = ['# Managed by the Alegria production Neon release broker.']
    for host, prefix in HOSTS.items():
        output += [f'{host} {{', '\t@docs path /api/docs /api/docs/* /api/docs-json /api/docs-yaml',
                   '\trespond @docs 404', '\theader Cache-Control "private, no-store"', '\tencode zstd gzip']
        if prefix:
            output += [f'\t@app not path {prefix} {prefix}/* /api /api/* /health', f'\trewrite @app {prefix}{{uri}}']
        output += [f'\treverse_proxy 127.0.0.1:{PORTS[slot]}', '}', '']
    return '\n'.join(output).encode()


def compose_bytes(slot, image, env_file):
    # JSON is valid Compose input, avoiding interpolation except the fixed healthcheck.
    # Les releves d'activite Neon vivent hors du conteneur : sans ce montage, le
    # fichier JSONL reste dans la couche du conteneur et disparait au changement
    # de slot. Le repertoire est cree et appartient a l'utilisateur du conteneur
    # (voir deploy/ansible/prod-runtime-env.yml).
    state_dir = str(Path(env_file).parent / 'state')
    return json.dumps({'services': {'api': {
        'image': image, 'restart': 'unless-stopped',
        'env_file': [{'path': str(env_file), 'format': 'raw'}],
        'volumes': [state_dir + ':/var/lib/alegria'],
        'environment': {'NODE_ENV': 'production', 'PORT': '3000', 'ALEGRIA_PRODUCTION_STRICT_DB': 'true',
                        'ALEGRIA_DISABLE_SWAGGER': 'true', 'PREVIEW_DEPLOYMENT': 'false',
                        'FAMILY_HEALTH_DEMO_OPEN': '', 'FAMILY_PREVIEW_DEMO_ENABLED': '',
                        'FAMILY_PREVIEW_MAIL_ENABLED': ''},
        'ports': [f'127.0.0.1:{PORTS[slot]}:3000'], 'user': 'node', 'mem_limit': '1g',
        'security_opt': ['no-new-privileges:true'], 'cap_drop': ['ALL'],
        'healthcheck': {'test': ['CMD', 'node', '-e', "fetch('http://127.0.0.1:3000/api').then(r=>r.json()).then(b=>process.exit(b.message==='Hello API'?0:1)).catch(()=>process.exit(1))"],
                        'interval': '5s', 'timeout': '3s', 'retries': 18, 'start_period': '15s'}
    }}}).encode()


def state_report(state):
    return {'active': state['active'], 'previous': state['previous'], 'private': state['private'],
            'active_sha': state['slots'][state['active']]['sha'] if state['active'] else 'none',
            'previous_sha': state['slots'][state['previous']]['sha'] if state['previous'] else None,
            'private_validated': state['validated'], 'withdraw_allowed': state['withdraw_allowed'],
            'slots': {key: {'sha': val['sha'], 'digest': val['runtime_digest'], 'port': PORTS[key]}
                      for key, val in state['slots'].items()}}


PROBE_TARGETS = (('gmail-smtp-in.l.google.com', 25), ('mx1.mail.ovh.net', 25),
                 ('smtp.gmail.com', 587), ('one.one.one.one', 443))
PROBE_TIMEOUT = 5


def probe_outcome(host, port):
    """One TCP connection attempt. Read-only: it opens the connection, then closes it."""
    started = time.monotonic()
    try:
        with socket.create_connection((host, port), timeout=PROBE_TIMEOUT):
            outcome = 'connected'
    except socket.timeout:
        outcome = 'timeout'
    except ConnectionRefusedError:
        outcome = 'refused'
    except OSError:
        outcome = 'error'
    return {'host': host, 'port': port, 'outcome': outcome,
            'elapsed_ms': int((time.monotonic() - started) * 1000)}


def source_address():
    # A connected UDP socket sends nothing; it only resolves the local source address.
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(('1.1.1.1', 53))
        return sock.getsockname()[0]
    except OSError:
        return None
    finally:
        sock.close()


def probe_report(probe=None):
    """Whether this host can reach an SMTP server directly. A refused connection still proves egress."""
    probe = probe or probe_outcome
    results = [probe(host, port) for host, port in PROBE_TARGETS]
    smtp = [row['outcome'] for row in results if row['port'] == 25]
    if any(outcome in ('connected', 'refused') for outcome in smtp):
        verdict = 'egress-25-open'
    elif all(outcome == 'timeout' for outcome in smtp):
        verdict = 'egress-25-blocked'
    else:
        verdict = 'inconclusive'
    return {'source_address': source_address(), 'verdict': verdict, 'results': results}


class Host:
    def __init__(self):
        self.root = STATE_DIR
        self.statefile = self.root / 'state.json'
        self.journal = self.root / 'edge-in-progress.json'
        self.prepare_journal = self.root / 'prepare-in-progress.json'

    def run(self, step, args, timeout=25, *, capture=True):
        # No inherited proxy, Docker remote socket, compose project, NODE_OPTIONS, registry credentials or CI environment.
        try:
            result = subprocess.run(args, cwd=self.root, env={
                'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'DOCKER_CONFIG': str(self.root / 'docker-config'),
                'LC_ALL': 'C', 'HOME': '/root'}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=timeout, check=True, text=True)
        except (OSError, subprocess.SubprocessError):
            raise Refused(step + ' failed; inspect the VPS before retrying') from None
        return result.stdout if capture else ''

    @contextlib.contextmanager
    def lock(self, path):
        with os.fdopen(os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), 'a') as fd:
            st = os.fstat(fd.fileno())
            require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and stat.S_IMODE(st.st_mode) == 0o600,
                    'unexpected lock permissions')
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            yield

    def load(self):
        require(not self.journal.exists(), 'incomplete edge transaction; manual reconciliation required')
        require(not self.prepare_journal.exists(), 'incomplete preparation; reconcile the private slot and database before retrying')
        return safe_json(trusted_file(self.statefile, 0o600).read_bytes())

    def save(self, state):
        atomic(self.statefile, json.dumps(state, sort_keys=True).encode(), 0o600)

    def commands(self, slot):
        return ['docker', 'compose', '--env-file', '/dev/null', '--project-name', PROJECTS[slot],
                '-f', str(self.root / f'compose-{slot}.json')]

    def image_id(self, image):
        return self.run('image attestation', ['docker', 'image', 'inspect', '--format', '{{.Id}}', image]).strip()

    def revision(self, image):
        return self.run('revision attestation', ['docker', 'image', 'inspect', '--format',
                        '{{index .Config.Labels "org.opencontainers.image.revision"}}', image]).strip()

    def listener(self, slot):
        lines = self.run('loopback listener check', ['ss', '-Hltn', f'sport = :{PORTS[slot]}']).splitlines()
        return [line.split()[3] for line in lines]

    def inspect_slot(self, slot, receipt):
        require(self.listener(slot) == [f'127.0.0.1:{PORTS[slot]}'], 'slot is not exclusively bound to loopback')
        container = self.run('pinned slot check', self.commands(slot) + ['ps', '-q', 'api']).strip()
        require(matches(container, r'[a-f0-9]{12,64}'), 'slot container is not unique and running')
        actual = self.run('running image check', ['docker', 'inspect', '--type', 'container', '--format',
                          '{{.Image}}', container]).strip()
        target = REPO + '@' + receipt['runtime_digest']
        require(actual == self.image_id(target) and self.revision(target) == receipt['sha'],
                'running image does not match pinned publication')

    def smoke(self, slot, receipt):
        self.inspect_slot(slot, receipt)
        base = f'http://127.0.0.1:{PORTS[slot]}'
        self.run('private smoke', ['bash', str(self.root / 'smoke.sh'), base], 120, capture=False)
        for host in ('intranet.alegria2027.fr', 'm.alegria2027.fr'):
            require(self.status_code(base + '/api/auth/logout', '-X', 'POST', '-H', f'Origin: https://{host}') == '204',
                    'managed cookie origin smoke failed')
        require(self.status_code(base + '/api/auth/logout', '-X', 'POST', '-H', 'Origin: https://fixture.invalid') == '403',
                'origin rejection smoke failed')
        require(self.status_code(base + '/api/docs-json') == '404', 'Swagger must be disabled')

    def status_code(self, url, *options):
        return self.run('bounded HTTP probe', ['curl', '--silent', '--show-error', '--max-time', '10',
                        '--output', '/dev/null', '--write-out', '%{http_code}', *options, url], 12).strip()

    def check_edge(self, slot):
        trusted_file(MAIN_CADDY, 0o644)
        expected_import = f'import {EDGE_FILE}'
        lines = MAIN_CADDY.read_text().splitlines()
        require(lines.count(expected_import) == 1, 'dedicated top-level Caddy import is not installed')
        require(trusted_file(EDGE_FILE, 0o644).read_bytes() == edge_bytes(slot),
                'Caddy production fragment does not match the recorded state')
        self.run('Caddy service', ['systemctl', 'is-active', '--quiet', 'caddy.service'])

    def adapted(self):
        return safe_json(self.run('Caddy config validate', ['caddy', 'adapt', '--config', str(MAIN_CADDY),
                                   '--adapter', 'caddyfile', '--validate']))

    def reload_edge(self):
        self.run('Caddy reload', ['systemctl', 'reload', 'caddy.service'])
        self.run('Caddy service', ['systemctl', 'is-active', '--quiet', 'caddy.service'])

    def public_smoke(self):
        for host, prefix in HOSTS.items():
            # Verify the actual TLS vhost and rewriting on this server, without following DNS or redirects.
            args = ['curl', '--fail', '--silent', '--show-error', '--max-time', '12', '--resolve',
                    f'{host}:443:127.0.0.1']
            base = 'https://' + host
            value = safe_json(self.run('public virtual host health', args + [base + '/health']))
            require(value.get('status') == 'ok' and value.get('database') == 'up'
                    and value.get('environment') == 'production', 'virtual host production DB health failed')
            html = self.run('public virtual host shell', args + [base + '/'])
            bundle = re.search(r'src="(main-[A-Za-z0-9]+\.js)"', html)
            require('<app-root' in html and bool(bundle) and
                    (not prefix or f'<base href="{prefix}/"' in html), 'virtual host frontend shell mismatch')
            self.run('public virtual host assets', args + ['--output', '/dev/null', base + '/' + bundle[1]])
            code = self.status_code(base + '/api/users/me', '--resolve', f'{host}:443:127.0.0.1')
            require(code in ('401', '403'), 'virtual host private route must be closed')

    def switch_edge(self, old, new, state):
        with self.lock(Path('/run/alegria-edge-update.lock')):
            self.check_edge(old)
            previous = self.adapted()
            previous_state = trusted_file(self.statefile, 0o600).read_bytes()
            atomic(self.journal, json.dumps({'from': old, 'to': new}).encode(), 0o600)
            try:
                atomic(EDGE_FILE, edge_bytes(new), 0o644)
                next_config = self.adapted()
                check_routing(previous, next_config, old, new)
                self.reload_edge()
                if new is not None:
                    # Startup may be waiting for the first TLS certificate. Keep the old route
                    # until validation except for this short, bounded post-reload probe.
                    for attempt in range(3):
                        try:
                            self.public_smoke()
                            break
                        except (Refused, ValueError):
                            if attempt == 2:
                                raise
                            time.sleep(8)
                self.save(state)
            except (Refused, OSError, ValueError):
                atomic(EDGE_FILE, edge_bytes(old), 0o644)
                atomic(self.statefile, previous_state, 0o600)
                self.reload_edge()
                if old is not None:
                    self.public_smoke()
                self.journal.unlink()
                raise
            self.journal.unlink()

    def preflight_target(self, slot, old_receipt):
        currently = self.listener(slot)
        if currently:
            require(old_receipt is not None, 'a different service owns the target port')
            self.inspect_slot(slot, old_receipt)
        mem = Path('/proc/meminfo').read_text()
        available = re.search(r'^MemAvailable:\s+(\d+)', mem, re.M)
        require(available and int(available[1]) >= 1572864, 'not enough free capacity for second slot')

    def begin_prepare(self, slot, release):
        atomic(self.prepare_journal, json.dumps({'slot': slot, 'sha': release['sha']}).encode(), 0o600)

    def finish_prepare(self):
        self.prepare_journal.unlink()

    def stage(self, slot, release, policy, running):
        base = self.root.parent
        envs = [trusted_file(base / f'{mode}.env', 0o600) for mode in ('identity', 'runtime', 'migration')]
        runtime = REPO + '@' + release['runtime_digest']
        migrator = REPO + '@' + release['migration_digest']
        for target in (runtime, migrator):
            self.run('registry pull by digest', ['docker', 'pull', target], 180, capture=False)
            require(self.revision(target) == release['sha'], 'published label does not match requested revision')
        run = ['docker', 'run', '--rm', '--user', 'node', '--cap-drop', 'ALL', '--security-opt',
               'no-new-privileges', '--memory', '1g', '--cpus', '1.5', '-e', 'NODE_ENV=production',
               '-e', 'ALEGRIA_PRODUCTION_STRICT_DB=true', '--env-file', str(envs[0])]
        checker = trusted_file(self.root / 'check-database.cjs', 0o644)
        for mode, env in zip(('runtime', 'migration'), envs[1:]):
            self.run('exact Neon endpoint, branch, role and TLS', run + ['--env-file', str(env), '--mount',
                     f'type=bind,src={checker},dst=/app/check-database.cjs,readonly', migrator,
                     'node', '/app/check-database.cjs', mode], 40, capture=False)
        migrate = run + ['--env-file', str(envs[2]), migrator, 'npm']

        inventory = trusted_file(self.root / 'migration-inventory.cjs', 0o644)

        def pending():
            result = safe_json(self.run('read-only migration inventory', run + ['--env-file', str(envs[2]), '--mount',
                               f'type=bind,src={inventory},dst=/app/migration-inventory.cjs,readonly', migrator,
                               'node', '/app/migration-inventory.cjs'], 90))
            require(isinstance(result, dict) and set(result) == {'pending'} and
                    type(result['pending']) is int and result['pending'] >= 0, 'invalid read-only inventory')
            return result['pending'] > 0

        changes_schema = pending()
        require(not changes_schema or policy == 'expand-only',
                'pending migrations: no production DDL allowed without a passing compatibility rehearsal')
        self.begin_prepare(slot, release)
        if changes_schema:
            self.run('approved additive migration', migrate + ['run', 'migration:run'], 220, capture=False)
            require(not pending(), 'unapplied migrations remain; do not activate')
            if running is not None:
                self.smoke(*running)
        atomic(self.root / f'compose-{slot}.json', compose_bytes(slot, runtime, envs[1]), 0o600)
        try:
            self.run('candidate startup', self.commands(slot) + ['up', '-d', '--pull', 'never', '--wait',
                     '--wait-timeout', '120', 'api'], 150, capture=False)
            self.smoke(slot, release)
        except (Refused, OSError):
            self.run('isolate the failed candidate', self.commands(slot) + ['stop', 'api'], 35, capture=False)
            raise


def route_groups(route):
    if 'group' in route:
        yield route
    for handler in route.get('handle', []):
        if handler.get('handler') == 'subroute':
            for child in handler.get('routes', []):
                yield from route_groups(child)


def normalized_routes(config, slot):
    found = set()
    retained_groups, production_groups = [], set()
    servers = config.get('apps', {}).get('http', {}).get('servers', {})
    for _, server in sorted(servers.items()):
        remainder = []
        for route in server.get('routes', []):
            hosts = [h for match in route.get('match', []) for h in match.get('host', [])]
            if not set(hosts).intersection(HOSTS):
                remainder.append(route)
                retained_groups.extend(route_groups(route))
                continue
            production_groups.update(val['group'] for val in route_groups(route))
            require(len(hosts) == 1 and hosts[0] not in found and slot in PORTS,
                    'ambiguous production vhost matcher')
            found.add(hosts[0])
            dials = []

            def proxies(component):
                if isinstance(component, list):
                    for val in component:
                        proxies(val)
                if isinstance(component, dict):
                    if component.get('handler') == 'reverse_proxy':
                        dials.extend(upstream.get('dial') for upstream in component.get('upstreams', []))
                    for val in component.values():
                        proxies(val)

            proxies(route)
            require(dials == [f'127.0.0.1:{PORTS[slot]}'], 'vhost upstream does not match the requested new slot')
        if 'routes' in server:
            server['routes'] = remainder
    require(found == (set(HOSTS) if slot else set()), 'production hosts do not match the expected scope')
    require(production_groups.isdisjoint(route['group'] for route in retained_groups),
            'production and unrelated routes share a Caddy group')
    # The Caddyfile adapter allocates groupN IDs as it discovers handles. Their
    # spelling can shift as a site is added, but membership and order cannot.
    groups = {}
    for route in retained_groups:
        group = route['group']
        if matches(group, r'group[0-9]+'):
            route['group'] = ['caddy-generated-group', groups.setdefault(group, len(groups))]
    return config


def check_routing(before, after, old, new):
    require(normalized_routes(before, old) == normalized_routes(after, new),
            'Caddy adaptation changed unrelated configuration; no reload performed')


def operate(host, request):
    op = validate_request(request)
    state = host.load()
    active = state['active']
    receipts = state['slots']
    host.check_edge(active)
    if op == 'status':
        return state_report(state)
    if op == 'probe':
        return {**state_report(state), 'probe': probe_report()}
    current = receipts[active]['sha'] if active else 'none'
    require(current == request['expected_active'], 'active revision changed; obtain a fresh status')
    if op == 'rollback':
        backup = state['previous']
        target = request['rollback_to']
        if target == 'none':
            require(backup is None and state['withdraw_allowed'], 'withdraw is allowed only after the first activation')
        else:
            require(backup in PORTS and receipts[backup]['sha'] == target, 'rollback target is not the recorded previous slot')
            host.smoke(backup, receipts[backup])
        state.update(active=backup, previous=active if backup else None, private=None, validated=False, withdraw_allowed=False)
        host.switch_edge(active, backup, state)
        return state_report(state)

    release = request['release']
    if op == 'prepare':
        require(release['sha'] != current, 'requested release is already active')
        existing = state['private']
        if existing and receipts[existing] == release:
            host.smoke(existing, release)
            return state_report(state)
        inactive = ('b' if 'a' in receipts else 'a') if active is None else ('a' if active == 'b' else 'b')
        require(state['previous'] != inactive or request['replace_rollback'],
                'the second slot is the current rollback target; confirm its replacement explicitly')
        host.preflight_target(inactive, receipts.get(inactive))
        host.stage(inactive, release, request['migration_policy'], (active, receipts[active]) if active else None)
        if state['previous'] == inactive:
            state['previous'] = None
        receipts[inactive] = release
        state.update(private=inactive, validated=False)
        host.save(state)
        host.finish_prepare()
    else:
        target = state['private']
        require(target in PORTS and target != active and receipts[target] == release,
                'a matching privately prepared release is required')
        host.smoke(target, release)
        if op == 'validate':
            state['validated'] = True
            host.save(state)
        else:
            require(state['validated'], 'a separate validation run must pass before activation')
            state.update(active=target, previous=active, private=None, validated=False, withdraw_allowed=active is None)
            host.switch_edge(active, target, state)
    return state_report(state)


def initialize(host, edge):
    require(not host.statefile.exists() and not host.journal.exists(), 'release cycle already initialized')
    values = {}
    for line in trusted_file(host.root.parent / '.release-current', 0o600).read_text().splitlines():
        key, value = line.split('=', 1)
        require(key not in values, 'invalid bootstrap receipt')
        values[key] = value
    require(set(values) == {'target', 'runtime', 'migration'} and matches(values['target'], SHA)
            and all(values[k].startswith(REPO + '@') and matches(values[k].split('@')[1], DIGEST)
                    for k in ('runtime', 'migration')) and values['runtime'] != values['migration'], 'invalid bootstrap receipt')
    receipt = {'version': 1, 'branch': 'bootstrap', 'sha': values['target'], 'publication_run': None, 'ci_run': None,
               'runtime_digest': values['runtime'].split('@')[1], 'migration_digest': values['migration'].split('@')[1]}
    host.check_edge(edge)
    require(not host.listener('b'), 'second slot already has a listener; stop and reconcile')
    env = trusted_file(host.root.parent / 'runtime.env', 0o600)
    atomic(host.root / 'compose-a.json', compose_bytes('a', values['runtime'], env), 0o600)
    host.smoke('a', receipt)
    if edge:
        host.public_smoke()
    host.save({'active': edge, 'previous': None, 'private': None, 'validated': False, 'withdraw_allowed': False,
               'slots': {'a': receipt}})


def main():
    require(os.geteuid() == 0, 'root and the installed restricted account are required')
    if not os.environ.get('SSH_ORIGINAL_COMMAND') and sys.argv[1:] in (['--render-dark'], ['--render-active-a']):
        sys.stdout.buffer.write(edge_bytes('a' if sys.argv[1] == '--render-active-a' else None))
        return
    host = Host()
    for folder in (host.root, host.root.parent):
        st = folder.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and stat.S_IMODE(st.st_mode) == 0o700,
                'deployment directory owner or permissions mismatch')
    with host.lock(host.root / '.cycle.lock'):
        # Serialize against the pilot bootstrap/provisioning path.
        with host.lock(host.root.parent / '.transport-lock'):
            if sys.argv[1:] in (['--initialize-dark'], ['--initialize-active-a']):
                initialize(host, 'a' if sys.argv[1] == '--initialize-active-a' else None)
                print(json.dumps(state_report(host.load()), sort_keys=True))
                return
            require(len(sys.argv) == 1 and not os.environ.get('SSH_ORIGINAL_COMMAND'), 'request is accepted on stdin only')
            data = sys.stdin.buffer.read(8193)
            require(len(data) <= 8192, 'request too large')
            request = safe_json(data)
            result = operate(host, request)
            print(json.dumps({'operation_run': request['operation_run'], **result}, sort_keys=True))


if __name__ == '__main__':
    try:
        main()
    except Refused as exc:
        raise SystemExit(f'Alegria production release refused: {exc}') from None
    except (OSError, ValueError, KeyError, TypeError):
        raise SystemExit('Alegria production release refused: invalid or incomplete host state; reconcile before retry.') from None
