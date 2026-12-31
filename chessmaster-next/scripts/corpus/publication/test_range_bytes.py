import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
from range_bytes import fetch_range,atomic_json


class Response:
    status_code=206
    def __init__(self,body,start,end,total,validator='snapshot'):
        self.body=body
        self.headers={'Content-Range':f'bytes {start}-{end}/{total}','Content-Length':str(end-start+1),'ETag':validator}
    def iter_content(self,_):yield self.body
    def close(self):pass


class RangeBytesTests(unittest.TestCase):
    def test_truncated_body_resumes_only_missing_bytes(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'part.tmp'
            with self.assertRaisesRegex(ValueError,'Truncated'):
                fetch_range('https://source.test/data',path,0,9,10,'snapshot',get=lambda *a,**k:Response(b'0123',0,9,10))
            self.assertEqual(json.loads(path.with_suffix('.prefix.json').read_text())['prefix_size'],4)
            def resumed(url,**kwargs):
                self.assertEqual(kwargs['headers']['Range'],'bytes=4-9')
                self.assertEqual(kwargs['headers']['If-Range'],'snapshot')
                return Response(b'456789',4,9,10)
            fetch_range('https://source.test/data',path,0,9,10,'snapshot',get=resumed)
            self.assertEqual(path.read_bytes(),b'0123456789')

    def test_corrupted_local_prefix_prevents_network_request(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'part.tmp';path.write_bytes(b'bad!')
            atomic_json(path.with_suffix('.prefix.json'),{'url':'https://source.test/data','validator':'snapshot','total':10,'start':0,'end':9,'prefix_size':4,'prefix_sha256':hashlib.sha256(b'good').hexdigest()})
            get=Mock()
            with self.assertRaisesRegex(ValueError,'checksum'):
                fetch_range('https://source.test/data',path,0,9,10,'snapshot',get=get)
            get.assert_not_called();self.assertEqual(path.read_bytes(),b'bad!')

    def test_changed_source_is_not_appended(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'part.tmp'
            with self.assertRaisesRegex(ValueError,'validator'):
                fetch_range('https://source.test/data',path,0,3,4,'snapshot',get=lambda *a,**k:Response(b'data',0,3,4,'changed'))
            self.assertFalse(path.exists())


if __name__=='__main__':unittest.main()
