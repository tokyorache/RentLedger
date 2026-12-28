#!/usr/bin/env python3
"""Refresh the bundle SRI metadata and inline CSP hashes."""
import base64
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def digest(content):
    return 'sha256-' + base64.b64encode(hashlib.sha256(content).digest()).decode()


def refresh(name):
    path = ROOT / name
    html = path.read_text(encoding='utf-8')
    scripts = [digest(s.encode()) for s in re.findall('<script>(.*?)</script>', html, re.S)]
    style, = re.findall('<style>(.*?)</style>', html, re.S)
    if name == 'index.html':
        entry, = re.findall('<script type="module" src="([^"]+)"', html)
        if not re.fullmatch(r'\./app\.bundle\.js\?v=\d+', entry):
            raise ValueError('Invalid bundle entry')
        bundle = (ROOT / 'app.bundle.js').read_bytes()
        integrity = digest(bundle)
        html = re.sub('<script type="module"[^>]+>', '<script type="module" src="' + entry +
                      '" integrity="' + integrity + '" crossorigin="anonymous">', html)
        scripts.append(integrity)
    html = re.sub(r'script-src [^;]+;', 'script-src ' + ' '.join("'" + s + "'" for s in scripts) + ';', html)
    html = re.sub(r"style-src 'self' '[^']+';", "style-src 'self' '" + digest(style.encode()) + "';", html)
    path.write_text(html, encoding='utf-8')


if __name__ == '__main__':
    for filename in ['index.html', '404.html']:
        refresh(filename)
