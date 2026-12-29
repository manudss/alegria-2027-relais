import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prune_images

DIGEST_A = 'sha256:' + 'a1' * 32
DIGEST_B = 'sha256:' + 'b2' * 32
DIGEST_C = 'sha256:' + 'c3' * 32


def line(identifier, tag):
    return json.dumps({'Repository': prune_images.REPOSITORY, 'Tag': tag, 'ID': identifier,
                       'Size': '3.7GB', 'CreatedSince': '2 days ago'})


class Fixture(unittest.TestCase):
    def setUp(self):
        self.calls = []

    def fake(self, mapping):
        def docker(*arguments):
            self.calls.append(arguments)
            key = ' '.join(arguments)
            for prefix, value in mapping.items():
                if key.startswith(prefix):
                    return value
            raise AssertionError('appel inattendu : ' + key)
        return docker

    def install(self, mapping):
        self.original = prune_images.docker
        prune_images.docker = self.fake(mapping)
        self.addCleanup(setattr, prune_images, 'docker', self.original)


class TestPlan(Fixture):
    def test_seule_une_image_qu_aucun_conteneur_n_utilise_est_retirable(self):
        self.install({
            'image ls': line(DIGEST_A, 'served') + '\n' + line(DIGEST_B, 'old') + '\n',
            'ps --all': 'ghcr.io/manudss/intranet-allegria-2027-preproduction:served\n',
            'image inspect': json.dumps([{'Id': DIGEST_A}]),
        })
        removable, kept = prune_images.plan()
        self.assertEqual([entry['id'] for entry in kept], [DIGEST_A])
        self.assertEqual([entry['id'] for entry in removable], [DIGEST_B])

    def test_une_image_referencee_par_son_identifiant_reste(self):
        self.install({
            'image ls': line(DIGEST_C, 'running') + '\n',
            'ps --all': DIGEST_C + '\n',
        })
        removable, kept = prune_images.plan()
        self.assertEqual(removable, [])
        self.assertEqual([entry['id'] for entry in kept], [DIGEST_C])

    def test_une_autre_depot_n_est_jamais_liste(self):
        other = json.dumps({'Repository': 'docker.io/library/postgres', 'Tag': 'latest',
                            'ID': DIGEST_A, 'Size': '1GB', 'CreatedSince': '1 day ago'})
        self.install({'image ls': other + '\n', 'ps --all': ''})
        removable, kept = prune_images.plan()
        self.assertEqual(removable, [])
        self.assertEqual(kept, [])

    def test_un_identifiant_inattendu_est_refuse(self):
        self.install({'image ls': line('sha256:court', 'x') + '\n', 'ps --all': ''})
        with self.assertRaises(prune_images.Refused):
            prune_images.plan()


class TestApply(Fixture):
    def test_sans_apply_rien_n_est_retire(self):
        self.install({
            'image ls': line(DIGEST_B, 'old') + '\n',
            'ps --all': '',
        })
        self.assertEqual(prune_images.main([]), 0)
        self.assertFalse([call for call in self.calls if call[:2] == ('image', 'rm')])

    def test_apply_retire_les_images_prevues(self):
        self.install({
            'image ls': line(DIGEST_B, 'old') + '\n',
            'ps --all': '',
            'image rm': DIGEST_B + '\n',
        })
        self.assertEqual(prune_images.main(['--apply']), 0)
        self.assertIn(('image', 'rm', DIGEST_B), self.calls)


if __name__ == '__main__':
    unittest.main()
