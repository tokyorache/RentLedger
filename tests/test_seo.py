"""Static SEO contract and exact Pages artifact, without executing JavaScript."""
from html.parser import HTMLParser
from pathlib import Path
import struct
import unittest
from urllib.parse import urlparse
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CANONICAL = 'https://rentledger.ru/'
FILES = {'robots.txt', 'sitemap.xml', 'og-cover.png'}


class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.meta = {}
        self.canonicals = []
        self.title = ''
        self.noscript = ''
        self.active = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'meta':
            key = attrs.get('property', attrs.get('name'))
            if key:
                self.meta.setdefault(key, []).append(attrs.get('content'))
        elif tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonicals.append(attrs.get('href'))
        elif tag in ('title', 'noscript'):
            self.active = tag

    def handle_endtag(self, tag):
        if tag == self.active:
            self.active = None

    def handle_data(self, data):
        if self.active == 'title':
            self.title += data
        elif self.active == 'noscript':
            self.noscript += data


class SeoContract(unittest.TestCase):
    def setUp(self):
        self.html = Document((ROOT / 'index.html').read_text(encoding='utf-8'))

    def test_static_head_and_no_javascript_description(self):
        self.assertEqual(self.html.canonicals, [CANONICAL])
        self.assertIn('RentalGames', self.html.title)
        self.assertIn('финансов', self.html.title)
        description, = self.html.meta['description']
        self.assertIn('Steam', description)
        self.assertIn('резервные копии', description)
        for word in ('RentalGames', 'доходы', 'выплаты', 'локально', 'JavaScript'):
            self.assertIn(word, self.html.noscript)
        self.assertNotIn('noindex', ' '.join(self.html.meta.get('robots', [])))

    def test_social_metadata_matches_real_local_image(self):
        m = self.html.meta
        for key, value in {
            'og:type':'website', 'og:locale':'ru_RU', 'og:site_name':'RentLedger',
            'og:title':self.html.title, 'og:description':m['description'][0],
            'og:url':CANONICAL, 'og:image':CANONICAL+'og-cover.png',
            'og:image:type':'image/png', 'og:image:width':'1200', 'og:image:height':'630',
            'twitter:card':'summary_large_image', 'twitter:image':CANONICAL+'og-cover.png',
        }.items():
            self.assertEqual(m[key], [value], key)
        self.assertTrue(m['og:image:alt'][0])
        self.assertEqual(m['twitter:image:alt'], m['og:image:alt'])
        image = (ROOT / urlparse(m['og:image'][0]).path.lstrip('/')).read_bytes()
        self.assertEqual(image[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(struct.unpack('>II', image[16:24]), (1200, 630))
        self.assertLess(len(image), 1024*1024)

    def test_robots_and_sitemap_list_only_public_root(self):
        robots = (ROOT / 'robots.txt').read_text()
        self.assertIn('User-agent: *\nAllow: /\n', robots)
        self.assertNotIn('Disallow: /\n', robots)
        self.assertIn('Sitemap: '+CANONICAL+'sitemap.xml', robots)
        self.assertIn('Disallow: /metrica-frame.html', robots)
        sitemap = ET.parse(ROOT / 'sitemap.xml')
        ns = {'s':'http://www.sitemaps.org/schemas/sitemap/0.9'}
        self.assertEqual(sitemap.getroot().tag, '{'+ns['s']+'}urlset')
        self.assertEqual([u.text for u in sitemap.findall('s:url/s:loc', ns)], [CANONICAL])
        self.assertEqual(len(sitemap.findall('s:url', ns)), 1)
        self.assertIn('noindex', Document((ROOT/'404.html').read_text()).meta['robots'][0])
