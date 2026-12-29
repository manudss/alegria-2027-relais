import importlib.util
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

PUMP = Path(__file__).resolve().parents[2] / 'mailman' / 'archiver' / 'pump.py'


def load():
    spec = importlib.util.spec_from_file_location('alegria_archiver_pump', PUMP)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TestPump(unittest.TestCase):
    def setUp(self):
        self.pump = load()

    def test_message_payload_carries_the_documented_contract(self):
        raw = (b'From: Camille <camille@example.org>\r\n'
               b'To: test-copil@test.liste.alegria2027.fr\r\n'
               b'Subject: =?utf-8?q?R=C3=A9union?=\r\n'
               b'Date: Tue, 29 Dec 2026 10:00:00 +0100\r\n'
               b'Message-ID: <abc@example.org>\r\n'
               b'In-Reply-To: <def@example.org>\r\n'
               b'Content-Type: text/plain; charset=utf-8\r\n'
               b'\r\n'
               b'Bonjour a tous.\r\n')
        import email
        import email.policy
        message = email.message_from_bytes(raw, policy=email.policy.default)
        body = self.pump.payload('test-copil@test.liste.alegria2027.fr', message)
        self.assertEqual(body['list'], 'test-copil@test.liste.alegria2027.fr')
        self.assertEqual(body['messageId'], '<abc@example.org>')
        self.assertEqual(body['inReplyTo'], '<def@example.org>')
        self.assertEqual(body['from'], 'camille@example.org')
        self.assertEqual(body['fromName'], 'Camille')
        self.assertEqual(body['body'], 'Bonjour a tous.')
        self.assertEqual(body['date'], '2026-12-29T09:00:00Z')
        self.assertNotIn('attachments', body)

    def test_rotation_removes_only_expired_copies(self):
        with tempfile.TemporaryDirectory() as root:
            list_dir = Path(root) / 'test-copil@test.liste.alegria2027.fr'
            archived = list_dir / 'archived'
            failed = list_dir / 'failed'
            archived.mkdir(parents=True)
            failed.mkdir()
            old = archived / 'vieux'
            fresh = archived / 'recent'
            quarantined = failed / 'casse'
            for path in (old, fresh, quarantined):
                path.write_bytes(b'message')
            expired = time.time() - (self.pump.ARCHIVED_RETENTION_DAYS + 1) * 86400
            os.utime(old, (expired, expired))
            failed_expired = time.time() - (self.pump.FAILED_RETENTION_DAYS + 1) * 86400
            os.utime(quarantined, (failed_expired, failed_expired))
            self.pump.rotate(str(list_dir))
            self.assertFalse(old.exists(), 'la copie archivee expiree doit partir')
            self.assertTrue(fresh.exists(), 'la copie archivee recente reste')
            self.assertFalse(quarantined.exists(), 'la quarantaine expiree doit partir')

    def test_rotation_leaves_a_list_without_subdirectories_alone(self):
        with tempfile.TemporaryDirectory() as root:
            list_dir = Path(root) / 'test-copil@test.liste.alegria2027.fr'
            (list_dir / 'new').mkdir(parents=True)
            self.pump.rotate(str(list_dir))
            self.assertTrue((list_dir / 'new').is_dir())


if __name__ == '__main__':
    unittest.main()
