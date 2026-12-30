"""Exercise the committed, reviewed public runtime build and deployment boundary."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('build_release', ROOT / 'scripts/build-release.py')
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)


def working_tree_git(*args):
    if args[0] == 'rev-parse':
        return b'working-tree-test\n'
    if args[0] == 'show':
        return (ROOT / args[1].split(':', 1)[1]).read_bytes()
    raise AssertionError(args)


class ReleasePackage(unittest.TestCase):
    def test_worker_and_notices_match_the_checked_runtime(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(release, 'git', working_tree_git):
            target = Path(temp) / 'release.zip'
            release.build('test', target, allow_metrica=True)
            with zipfile.ZipFile(target) as bundle:
                self.assertIsNone(bundle.testzip())
                self.assertIn(b"register('./sw.js'", bundle.read('index.html'))
                self.assertEqual(bundle.read('sw.js'), (ROOT / 'sw.js').read_bytes())
                self.assertEqual(set(bundle.namelist()), release.PUBLIC_RUNTIME_FILES)
                self.assertFalse(any(name.startswith(('prototypes/', 'tests/', 'docs/', 'scripts/', '.git/')) for name in bundle.namelist()))
                self.assertFalse(any(name.endswith(('.json', '.py', '.key', '.pem')) for name in bundle.namelist()))
                for name in ('manifest.webmanifest','icon-192.png','404.html','THIRD-PARTY-NOTICES.txt','fonts/Manrope-LICENSE.txt','fonts/Inter-LICENSE.txt'):
                    self.assertIn(name, bundle.namelist())
                for name in ('robots.txt', 'sitemap.xml', 'og-cover.png'):
                    self.assertEqual(bundle.read(name), (ROOT / name).read_bytes())
                    self.assertNotIn(name, bundle.read('sw.js').decode().split('const SHELL_FILES = [', 1)[1].split('];', 1)[0])
                self.assertIn(b'Cole Bemis', bundle.read('THIRD-PARTY-NOTICES.txt'))
                self.assertIn(b'./THIRD-PARTY-NOTICES.txt', bundle.read('sw.js'))
                self.assertIn(b'METRICA_RELEASE_ENABLED = true', bundle.read('app.bundle.js'))

    def test_unreviewed_prototype_in_shell_fails_before_creating_archive(self):
        def fake_git(*args):
            data = working_tree_git(*args)
            if args[0] == 'show' and args[1].endswith(':sw.js'):
                return data.replace(b"'./index.html',", b"'./index.html', './prototypes/market/data/market.json',")
            return data
        with tempfile.TemporaryDirectory() as temp, patch.object(release, 'git', fake_git):
            target = Path(temp) / 'release.zip'
            with self.assertRaisesRegex(ValueError, 'Unreviewed release paths'):
                release.build('test', target, allow_metrica=True)
            self.assertFalse(target.exists())

    def test_prototype_api_or_link_in_runtime_fails_closed(self):
        for marker in (b'fetch("https://store.steampowered.com/api/appdetails")', b'href="./prototypes/payback/"'):
            def fake_git(*args):
                data = working_tree_git(*args)
                return data + marker if args[0]=='show' and args[1].endswith(':app.bundle.js') else data
            with self.subTest(marker=marker), tempfile.TemporaryDirectory() as temp, patch.object(release, 'git', fake_git):
                target = Path(temp) / 'release.zip'
                with self.assertRaisesRegex(ValueError, 'Deferred prototype reference'):
                    release.build('test', target, allow_metrica=True)
                self.assertFalse(target.exists())

    def test_active_analytics_requires_explicit_package_approval(self):
        def fake_git(*args):
            data=working_tree_git(*args)
            return data
        with tempfile.TemporaryDirectory() as temp, patch.object(release, 'git', fake_git):
            target=Path(temp)/'release.zip'
            with self.assertRaisesRegex(ValueError,'analytics must remain disabled'):
                release.build('test',target)
            self.assertFalse(target.exists())

    def test_tampered_bundle_is_rejected_before_archive_creation(self):
        def fake_git(*args):
            data=working_tree_git(*args)
            return data + b'\n/* changed bytes */' if args[0]=='show' and args[1].endswith(':app.bundle.js') else data
        with tempfile.TemporaryDirectory() as temp, patch.object(release, 'git', fake_git):
            target=Path(temp)/'release.zip'
            with self.assertRaisesRegex(ValueError,'Bundle generation or integrity'):
                release.build('test',target, allow_metrica=True)
            self.assertFalse(target.exists())

    def test_pages_workflow_publishes_only_reviewed_artifact_on_manual_main_dispatch(self):
        workflow=(ROOT/'.github/workflows/pages.yml').read_text()
        self.assertIn('workflow_dispatch:',workflow)
        self.assertNotIn('\n  push:',workflow)
        self.assertNotIn('\n  schedule:',workflow)
        self.assertNotIn('\n  pull_request:',workflow)
        self.assertIn("github.ref == 'refs/heads/main' && inputs.confirm_release",workflow)
        self.assertIn('default: false',workflow)
        self.assertIn('reviewed_sha256:', workflow)
        self.assertIn('confirm_analytics:', workflow)
        self.assertIn('flags+=(--allow-metrica)', workflow)
        self.assertIn('REVIEWED_SHA256: ${{ inputs.reviewed_sha256 }}', workflow)
        self.assertIn('^[0-9a-f]{64}$', workflow)
        self.assertLess(workflow.index('sha256sum --check --strict'), workflow.index('python3 -m zipfile -e'))
        self.assertEqual(workflow.count('actions/upload-pages-artifact@'), 1)
        self.assertEqual({p.name for p in (ROOT/'.github/workflows').iterdir()}, {'ci.yml','pages.yml'})
        ci = (ROOT/'.github/workflows/ci.yml').read_text()
        self.assertNotIn('pages: write', ci)
        self.assertNotIn('deploy-pages', ci)
        self.assertNotIn('upload-pages-artifact', ci)
        self.assertIn('python3 scripts/build-release.py --ref "$GITHUB_SHA"',workflow)
        self.assertIn('path: ${{ runner.temp }}/rentledger-pages',workflow)
        self.assertIn('uses: actions/deploy-pages@',workflow)
        self.assertFalse((ROOT/'prototypes').exists())
        self.assertFalse((ROOT/'.github/workflows/market-collect.yml').exists())


if __name__ == '__main__':
    unittest.main()
