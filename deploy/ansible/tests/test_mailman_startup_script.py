import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / 'roles' / 'mailman_stack' / 'files' / 'mailman-config.sh'
class TestStartupScript(unittest.TestCase):
    def test_enables_the_prototype_archiver_on_the_persistent_copy(self):
        text = SCRIPT.read_text(encoding='utf-8')
        self.assertIn('[archiver.prototype]', text)
        self.assertIn('enable: yes', text)
        self.assertIn('/opt/mailman/var/etc/mailman.cfg', text)
        self.assertIn('exec master --force', text)
        self.assertIn('cp /etc/mailman.cfg', text)


if __name__ == '__main__':
    unittest.main()
