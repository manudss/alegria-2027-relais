#!/usr/bin/env python3
import copy
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest

from broker import HOSTS, PORTS, PROBE_TARGETS, Refused, check_routing, edge_bytes, operate, probe_report, validate_request, REPO

A, B, C = 'a' * 40, 'b' * 40, 'c' * 40


def release(sha):
    return {'version': 1, 'branch': 'prod', 'sha': sha, 'publication_run': '123', 'ci_run': '456',
            'runtime_digest': 'sha256:' + (sha + sha)[:64], 'migration_digest': 'sha256:' + '0' * 64}


def req(op, target=None, active='none', rollback='', replace=False):
    return {'version': 1, 'operation': op, 'expected_active': active if op not in ('status', 'probe') else '', 'rollback_to': rollback,
            'migration_policy': 'no-pending', 'migration_evidence': '', 'operation_run': '123',
            'attempt': '1', 'release': release(target) if target else None, 'replace_rollback': replace}


class Fixture:
    def __init__(self):
        self.state = {'active': None, 'previous': None, 'private': None, 'validated': False,
                      'withdraw_allowed': False, 'slots': {'a': release(A)}}
        self.edge = None
        self.log = []
        self.failed_edge = False
        self.rows = {9, 27}

    def load(self):
        return copy.deepcopy(self.state)

    def check_edge(self, slot):
        if self.edge != slot:
            raise Refused('edge mismatch')

    def preflight_target(self, slot, old):
        self.log.append(('target', slot))

    def stage(self, slot, payload, policy, running):
        self.log.append(('stage', slot, payload['sha'], policy))

    def finish_prepare(self):
        pass

    def smoke(self, slot, payload):
        self.log.append(('smoke', slot, payload['sha']))

    def save(self, state):
        self.state = copy.deepcopy(state)

    def switch_edge(self, old, new, state):
        if self.failed_edge:
            raise Refused('simulated reload failure')
        self.log.append(('edge', old, new))
        self.edge = new
        self.save(state)


class WorkflowContract(unittest.TestCase):
    def setUp(self):
        self.host = Fixture()

    def execute(self, *args, **kwargs):
        return operate(self.host, req(*args, **kwargs))

    def prepare_and_activate(self, sha, active='none', replace=False):
        self.execute('prepare', sha, active, replace=replace)
        self.execute('validate', sha, active)
        return self.execute('activate', sha, active)

    def test_initial_dark_prepare_validation_activation_withdraw(self):
        self.assertEqual(self.execute('status')['active_sha'], 'none')
        self.execute('prepare', B)
        self.assertIsNone(self.host.edge)
        with self.assertRaisesRegex(Refused, 'separate validation'):
            self.execute('activate', B)
        self.assertTrue(self.execute('validate', B)['private_validated'])
        self.assertEqual(self.execute('activate', B)['active_sha'], B)
        mark = len(self.host.log)
        self.assertEqual(self.execute('rollback', active=B, rollback='none')['active_sha'], 'none')
        self.assertEqual(self.host.log[mark:], [('edge', 'b', None)])
        self.assertEqual(self.host.rows, {9, 27})

    def test_probe_is_read_only_and_never_touches_the_release(self):
        before = self.host.load()
        report = self.execute('probe')
        self.assertEqual(self.host.load(), before)
        self.assertIsNone(self.host.edge)
        self.assertEqual(self.host.log, [])
        self.assertEqual(report['active_sha'], 'none')
        self.assertIn(report['probe']['verdict'], ('egress-25-open', 'egress-25-blocked', 'inconclusive'))
        self.assertEqual([(row['host'], row['port']) for row in report['probe']['results']],
                         [(host, port) for host, port in PROBE_TARGETS])
        with self.assertRaisesRegex(Refused, 'status does not change state'):
            self.execute('probe', B)

    def test_probe_verdict_separates_blocked_from_open_and_unknown(self):
        def outcome(mapping):
            return lambda host, port: {'host': host, 'port': port, 'outcome': mapping.get(port, 'connected'),
                                       'elapsed_ms': 1}
        self.assertEqual(probe_report(outcome({25: 'timeout'}))['verdict'], 'egress-25-blocked')
        self.assertEqual(probe_report(outcome({25: 'refused'}))['verdict'], 'egress-25-open')
        self.assertEqual(probe_report(outcome({25: 'connected'}))['verdict'], 'egress-25-open')
        self.assertEqual(probe_report(outcome({25: 'error'}))['verdict'], 'inconclusive')

    def test_live_reload_and_application_rollback(self):
        self.host.state['active'] = self.host.edge = 'a'
        self.assertEqual(self.prepare_and_activate(B, A)['active_sha'], B)
        mark = len(self.host.log)
        after = self.execute('rollback', active=B, rollback=A)
        self.assertEqual((after['active_sha'], after['previous_sha']), (A, B))
        self.assertEqual(self.host.log[mark:], [('smoke', 'a', A), ('edge', 'b', 'a')])
        self.assertEqual(self.host.rows, {9, 27})

    def test_preserve_rollback_if_operator_does_not_explicitly_retire_it(self):
        self.host.state['active'] = self.host.edge = 'a'
        self.prepare_and_activate(B, A)
        with self.assertRaisesRegex(Refused, 'rollback target'):
            self.execute('prepare', C, B)
        self.assertEqual(self.execute('status')['previous_sha'], A)
        self.execute('prepare', C, B, replace=True)
        self.assertEqual(self.execute('status')['private'], 'a')
        with self.assertRaisesRegex(Refused, 'first activation'):
            self.execute('rollback', active=B, rollback='none')

    def test_wrong_expected_active_or_attested_release_is_refused(self):
        self.host.state['active'] = self.host.edge = 'a'
        before = self.host.load()
        with self.assertRaisesRegex(Refused, 'active revision changed'):
            self.execute('prepare', B, C)
        with self.assertRaisesRegex(Refused, 'matching privately prepared'):
            self.execute('validate', B, A)
        self.assertEqual(self.host.load(), before)
        invalid = req('prepare', B, A)
        invalid['release']['runtime_digest'] = REPO + ':latest'
        with self.assertRaisesRegex(Refused, 'invalid publication'):
            validate_request(invalid)

    def test_edge_error_does_not_advance_release_state(self):
        self.execute('prepare', B)
        self.execute('validate', B)
        expected = self.host.load()
        self.host.failed_edge = True
        with self.assertRaisesRegex(Refused, 'simulated reload failure'):
            self.execute('activate', B)
        self.assertEqual(self.host.load(), expected)
        self.assertIsNone(self.host.edge)

    def test_expand_metadata_must_be_anchored_to_active_and_publication(self):
        request = req('prepare', B, A)
        request.update(migration_policy='expand-only', migration_evidence='https://github.com/manudss/intranet-allegria-2027/actions/runs/123')
        self.assertEqual(validate_request(request), 'prepare')
        request['expected_active'] = 'none'
        with self.assertRaisesRegex(Refused, 'rehearsal evidence'):
            validate_request(request)


class RoutingGroupContract(unittest.TestCase):
    @staticmethod
    def routes(groups, *, body='unchanged'):
        children = [{'group': group, 'handle': [{'handler': 'static_response', 'body': body}]}
                    for group in groups]
        outside = {'match': [{'host': ['outside.fixture.invalid']}],
                   'handle': [{'handler': 'subroute', 'routes': children}]}
        return {'apps': {'http': {'servers': {'srv0': {'routes': [outside]}}}}}

    def test_adapter_group_ids_can_shift_without_a_semantic_change(self):
        check_routing(self.routes(['group3', 'group3', 'group4']),
                      self.routes(['group4', 'group4', 'group5']), None, None)

    def test_group_membership_and_unrelated_configuration_are_preserved(self):
        groups = ['group3', 'group3', 'group4']
        for changed in (self.routes(['group4', 'group5', 'group5']),
                        self.routes(['group4', 'group4', 'group4']),
                        self.routes(['group4', 'group4', 'custom']),
                        self.routes(groups, body='changed')):
            with self.subTest(changed=changed), self.assertRaisesRegex(Refused, 'unrelated'):
                check_routing(self.routes(groups), changed, None, None)

    def test_production_cannot_share_an_unrelated_group(self):
        after = self.routes(['group4'])
        after['apps']['http']['servers']['srv0']['routes'] += [
            {'match': [{'host': [host]}], 'group': 'group4' if index == 0 else f'group{20+index}',
             'handle': [{'handler': 'reverse_proxy', 'upstreams': [{'dial': f'127.0.0.1:{PORTS["b"]}'}]}]}
            for index, host in enumerate(HOSTS)]
        with self.assertRaisesRegex(Refused, 'share a Caddy group'):
            check_routing(self.routes(['group3']), after, None, 'b')


@unittest.skipUnless(os.environ.get('CADDY_BIN') or shutil.which('caddy'), 'Caddy binary unavailable')
class CaddyContract(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.caddy = os.environ.get('CADDY_BIN') or shutil.which('caddy')
        self.fragment = self.root / 'production.caddy'
        self.config = self.root / 'Caddyfile'
        self.http = self.free_port()
        self.admin = self.free_port()
        self.config.write_text(f'{{\n auto_https off\n http_port {self.http}\n admin 127.0.0.1:{self.admin}\n}}\n'
                               f'outside.fixture.invalid {{\n respond "untouched"\n}}\nimport {self.fragment}\n')

    def free_port(self):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            return sock.getsockname()[1]

    def adapt(self, slot, *, plain_http=False):
        fragment = edge_bytes(slot)
        if plain_http:
            for host in HOSTS:
                fragment = fragment.replace(f"{host} {{".encode(), f"http://{host} {{".encode())
        self.fragment.write_bytes(fragment)
        return json.loads(subprocess.run([self.caddy, 'adapt', '--config', str(self.config), '--adapter', 'caddyfile',
                                          '--validate'], capture_output=True, check=True, text=True).stdout)

    def test_actual_caddy_adaptation_preserves_unrelated_routes(self):
        for before, after in ((None, 'a'), ('a', 'b'), ('b', 'a'), ('a', None)):
            check_routing(self.adapt(before), self.adapt(after), before, after)
        before = self.adapt('a')
        self.config.write_text(self.config.read_text().replace('untouched', 'changed'))
        after = self.adapt('b')
        with self.assertRaisesRegex(Refused, 'unrelated'):
            check_routing(before, after, 'a', 'b')

    def test_real_caddy_reloads_and_forwards_all_host_paths(self):
        servers = []
        for slot, port in PORTS.items():
            class Upstream(BaseHTTPRequestHandler):
                def do_GET(self):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(f'{self.server.slot}:{self.path}'.encode())

                def log_message(self, *args):
                    pass
            # Host ports are deliberately loopback only. The fixture uses the real contract.
            server = ThreadingHTTPServer(('127.0.0.1', port), Upstream)
            server.slot = slot
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            servers.append(server)
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
        self.config.write_text(self.config.read_text().replace('outside.fixture.invalid {', 'http://outside.fixture.invalid {'))
        self.adapt('a', plain_http=True)
        proc = subprocess.Popen([self.caddy, 'run', '--config', str(self.config), '--adapter', 'caddyfile'],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        def stop():
            proc.terminate()
            proc.communicate(timeout=10)
        self.addCleanup(stop)

        def get(host, path='/'):
            c = http.client.HTTPConnection('127.0.0.1', self.http, timeout=5)
            try:
                c.request('GET', path, headers={'Host': host})
                r = c.getresponse()
                return r.status, r.read().decode()
            finally:
                c.close()
        for _ in range(40):
            try:
                if get('outside.fixture.invalid') == (200, 'untouched'):
                    break
            except OSError:
                time.sleep(0.1)
        self.assertIsNone(proc.poll())
        for slot in ('a', 'b', 'a'):
            self.adapt(slot, plain_http=True)
            reload = subprocess.run([self.caddy, 'reload', '--address', f'127.0.0.1:{self.admin}', '--config', str(self.config),
                            '--adapter', 'caddyfile'], capture_output=True, text=True)
            self.assertEqual(reload.returncode, 0, reload.stderr)
            for host, prefix in HOSTS.items():
                self.assertEqual(get(host), (200, f'{slot}:{prefix}/'))
                self.assertEqual(get(host, '/health'), (200, f'{slot}:/health'))
                self.assertEqual(get(host, '/api/users/me'), (200, f'{slot}:/api/users/me'))
                self.assertEqual(get(host, '/api/docs')[0], 404)
            self.assertEqual(get('outside.fixture.invalid'), (200, 'untouched'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
