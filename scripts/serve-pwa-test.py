#!/usr/bin/env python3
"""Private LAN-only HTTPS test server for static builds on one stable origin.
Requires a separately generated certificate/key and a random access path.
Never exposes the repository, certificate keys or user backups.
"""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import mimetypes
from pathlib import Path
import re
import ssl
from urllib.parse import unquote, urlsplit

BUILDS = ('old', 'rc2', 'rc3', 'rc4', 'rc5', 'rc6', 'rc7', 'rc8', 'rc9', 'rc10')


def setting(root, name):
    return (root / name).read_text().strip()


def select(root, build):
    if build not in BUILDS or not (root / build / 'sw.js').is_file():
        raise ValueError('Missing or invalid build')
    temp = root / 'active-build.next'
    temp.write_text(build + '\n')
    temp.replace(root / 'active-build.txt')


def resolve_asset(root, token, target, fixed_build=None):
    path = unquote(urlsplit(target).path)
    prefix = '/' + token + '/'
    if not path.startswith(prefix):
        return None
    relative = path[len(prefix):] or 'index.html'
    if '\\' in relative or any(part in ('..', '.', '') for part in relative.rstrip('/').split('/')):
        return None
    build = fixed_build or setting(root, 'active-build.txt')
    if build not in BUILDS:
        return None
    base = (root / build).resolve()
    asset = (base / relative).resolve()
    if asset.is_dir():
        asset = (asset / 'index.html').resolve()
    if not asset.is_relative_to(base) or not asset.is_file():
        return None
    if any(part.startswith('.') for part in asset.relative_to(base).parts):
        return None
    return asset


def serve(root, host, port, fixed_build=None):
    ip = ipaddress.ip_address(host)
    if not isinstance(ip, ipaddress.IPv4Address) or not (ip.is_loopback or any(ip in ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))):
        raise ValueError('Bind to a private IPv4 address or loopback only (not 0.0.0.0)')
    token = setting(root, 'access-token.txt')
    if not re.fullmatch(r'[a-f0-9]{32,64}', token):
        raise ValueError('Invalid private access path')
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass  # Keep private access URL out of logs.
        def do_GET(self):
            self.deliver(False)
        def do_HEAD(self):
            self.deliver(True)
        def deliver(self, head):
            try:
                asset = resolve_asset(root, token, self.path, fixed_build)
            except (OSError, ValueError):
                asset = None
            if asset is None:
                self.send_error(404)
                return
            data = asset.read_bytes()
            kind = {'.js':'application/javascript', '.webmanifest':'application/manifest+json', '.woff2':'font/woff2'}.get(asset.suffix, mimetypes.guess_type(asset.name)[0] or 'application/octet-stream')
            self.send_response(200)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(data)))
            # ZIP timestamps are fixed for reproducibility, not for HTTP validators.
            # Fresh worker/update requests must never receive stale 304 responses.
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.end_headers()
            if not head:
                self.wfile.write(data)
    httpd = ThreadingHTTPServer((host, port), Handler)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(root / 'server.pem', root / 'server-key.pem')
    httpd.socket = tls.wrap_socket(httpd.socket, server_side=True)
    print(f'Private HTTPS PWA test: https://{host}:{port}/{token}/', flush=True)
    print(f'Active build: {fixed_build or setting(root, "active-build.txt")}. Ctrl+C stops the server.', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True, type=Path)
    parser.add_argument('--bind', default=None)
    parser.add_argument('--port', type=int, default=8843)
    parser.add_argument('--select', choices=BUILDS)
    parser.add_argument('--fixed-build', choices=BUILDS)
    args = parser.parse_args()
    root = args.root.resolve()
    if args.select:
        select(root, args.select)
        print('Selected:', args.select)
    else:
        serve(root, args.bind or setting(root, 'host.txt'), args.port, args.fixed_build)


if __name__ == '__main__':
    main()
