#!/usr/bin/env python3
"""Build a static RentLedger release ZIP from a committed revision only."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]

# Independently reviewed static runtime list. New shell resources require explicit review.
PUBLIC_RUNTIME_FILES = frozenset({
    '404.html',
    'app.bundle.js',
    'THIRD-PARTY-NOTICES.txt',
    'apple-touch-icon.png',
    'favicon.ico',
    'fonts/Inter-LICENSE.txt',
    'fonts/InterVariable.woff2',
    'fonts/Manrope-Bold.ttf',
    'fonts/Manrope-ExtraBold.ttf',
    'fonts/Manrope-LICENSE.txt',
    'fonts/Manrope-Medium.ttf',
    'fonts/Manrope-Regular.ttf',
    'fonts/Manrope-SemiBold.ttf',
    'fonts/RAISKY-Black.ttf',
    'fonts/RAISKY-LICENSE.txt',
    'graphite.css',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png',
    'icon.svg',
    'index.html',
    'manifest.webmanifest',
    'metrica-frame.html',
    'styles.css',
    'sw.js',
    'robots.txt',
    'sitemap.xml',
    'og-cover.png',
})
NETWORK_PROTOTYPE_REFERENCES = (
    b'prototypes/', b'api/appdetails', b'api.steampowered.com',
    b'rentalgames.ru/index.php', b'market.json', b'steam-prices.json',
    b'tariffs.json', b'own-stats.json',
)


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def build(ref, output, *, allow_metrica=False):
    commit = git("rev-parse", "--verify", ref + "^{commit}").decode().strip()
    def read(path):
        return git("show", f"{commit}:{path}")

    version = json.loads(read("package.json"))["version"]
    sw = read("sw.js").decode()
    shell_literal = sw.split("const SHELL_FILES = [", 1)[1].split("];", 1)[0]
    shell = {m[2:] for m in re.findall(r"'(\./[^']*)'", shell_literal)} - {""}
    public = shell | {"404.html", "sw.js", "robots.txt", "sitemap.xml", "og-cover.png"}
    if public != PUBLIC_RUNTIME_FILES:
        raise ValueError(f"Unreviewed release paths: {sorted(public ^ PUBLIC_RUNTIME_FILES)}")
    # Keep the artifact limited to the public runtime; read and inspect committed bytes
    # before creating the archive. The SW has a deliberate network-only exclusion for
    # old prototype paths; other runtime files must not reference those resources.
    payloads = {path: read(path) for path in sorted(public)}
    for path, data in payloads.items():
        if path != "sw.js" and path.endswith((".html", ".js", ".css", ".webmanifest")):
            if any(token in data.lower() for token in NETWORK_PROTOTYPE_REFERENCES):
                raise ValueError(f"Deferred prototype reference in {path}")
    flags = re.findall(rb"\bMETRICA_RELEASE_ENABLED = (true|false);", payloads["app.bundle.js"])
    if flags not in ([b"false"], [b"true"]):
        raise ValueError("Missing or ambiguous public analytics gate")
    if flags == [b"true"] and not allow_metrica:
        raise ValueError("Public analytics must remain disabled unless explicitly approved")
    # The browser must execute the exact reviewed bundle and not import a module graph.
    integrity = b'sha256-' + base64.b64encode(hashlib.sha256(payloads['app.bundle.js']).digest())
    entry = re.findall(rb'<script type="module" src="\./app\.bundle\.js\?v=(\d+)" integrity="([^"]+)" crossorigin="anonymous"></script>', payloads['index.html'])
    csp = re.search(rb'script-src ([^;]+);', payloads['index.html'])
    generation = re.search(r'rg-analytics-shell-v(\d+)-mvp', sw)
    if (len(entry) != 1 or not generation or entry[0] != (generation[1].encode(), integrity)
            or not csp or b"'" + integrity + b"'" not in csp[1].split()
            or b'type="importmap"' in payloads['index.html']):
        raise ValueError("Bundle generation or integrity does not match HTML and CSP")
    output = Path(output)
    if output.exists():
        raise FileExistsError(output)
    # Fixed order, timestamps and stored bytes for identical hashes across zlib versions.
    with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_STORED) as archive:
        for path in sorted(public):
            assert not path.startswith("/") and ".." not in Path(path).parts
            info = zipfile.ZipInfo(path, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, payloads[path])
    with zipfile.ZipFile(output) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == public
        assert archive.read("index.html") == read("index.html")
        assert archive.read("sw.js") == read("sw.js")
    print(f"Version {version} | commit {commit} | files {len(public)}")
    print(f"SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()} | {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", default="HEAD")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--allow-metrica", action="store_true", help="Explicit approval for a reviewed consent-gated analytics package")
    args = parser.parse_args()
    build(args.ref, args.output, allow_metrica=args.allow_metrica)
