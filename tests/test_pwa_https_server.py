"""Regression checks: same origin, no repository/keys or directory listings."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location('server', Path(__file__).resolve().parents[1] / 'scripts/serve-pwa-test.py')
server = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(server)

class PrivateServer(unittest.TestCase):
    def test_strict_access_path_and_build_switch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for version in server.BUILDS:
                (root / version).mkdir()
                (root / version / 'index.html').write_text(version)
                (root / version / 'sw.js').write_text(version)
            (root / 'server-key.pem').write_text('private')
            token = 'a' * 32
            prefix = '/' + token + '/'
            server.select(root, 'old')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'old')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc2').read_text(), 'rc2')
            server.select(root, 'rc2')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'rc2')
            self.assertEqual(server.resolve_asset(root, token, prefix + 'sw.js?v=3').read_text(), 'rc2')
            server.select(root, 'rc3')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'rc3')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc2').read_text(), 'rc2')
            server.select(root, 'rc4')
            self.assertEqual(server.resolve_asset(root, token, prefix + '?graphite=0').read_text(), 'rc4')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc3').read_text(), 'rc3')
            server.select(root, 'rc5')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'rc5')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc4').read_text(), 'rc4')
            server.select(root, 'rc6')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'rc6')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc5').read_text(), 'rc5')
            server.select(root, 'rc7')
            self.assertEqual(server.resolve_asset(root, token, prefix).read_text(), 'rc7')
            self.assertEqual(server.resolve_asset(root, token, prefix, 'rc6').read_text(), 'rc6')
            for url in ('/', '/sw.js', prefix + '../server-key.pem', prefix + '%2e%2e/server-key.pem', prefix + '.git/config', prefix + 'missing'):
                self.assertIsNone(server.resolve_asset(root, token, url), url)

if __name__ == '__main__':
    unittest.main()
