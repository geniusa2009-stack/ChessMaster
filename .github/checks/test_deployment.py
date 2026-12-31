"""Exercise the production smoke gate on a disposable loopback site."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest

from deployment import check


class Recovery(unittest.TestCase):
    def test_restore(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=tmp))
            self.addCleanup(server.server_close)
            Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.shutdown)
            url = 'http://127.0.0.1:'+str(server.server_port)
            (root/'corpus').mkdir()
            def deploy(commit, tags, html):
                (root/'corpus/deployed.json').write_text(json.dumps(dict(commit=commit, tags=tags)))
                (root/'index.html').write_bytes(html)
            previous = ('a'*40, 'corpus-site-old', b'working')
            candidate = ('b'*40, 'corpus-site-new', b'updated')
            deploy(*previous)
            check(url, *previous, attempts=1)
            for invalid in [(previous[0], *candidate[1:]),
                            (candidate[0], previous[1], candidate[2]),
                            (*candidate[:2], b'corrupt')]:
                deploy(*invalid)
                with self.assertRaises(ValueError):
                    check(url, *candidate, attempts=1)
                deploy(*previous)
                check(url, *previous, attempts=1)
            deploy(*candidate)
            check(url, *candidate, attempts=1)
            (root/'sw.js').write_bytes(b'old')
            with self.assertRaises(ValueError):
                check(url, *candidate, attempts=1, assets={'sw.js': b'new'})
            (root/'sw.js').write_bytes(b'new')
            check(url, *candidate, attempts=1, assets={'sw.js': b'new'})


if __name__ == '__main__':
    unittest.main()
