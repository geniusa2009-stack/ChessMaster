import gzip,hashlib,json,sqlite3,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import download
class DownloadTests(unittest.TestCase):
 def test_bad_checksum_keeps_existing_file(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'a.gz';p.write_bytes(b'old')
   class Response:
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def raise_for_status(self):pass
    def iter_content(self,*args):yield b'bad'
   with patch('download.requests.get',return_value=Response()):
    with self.assertRaises(ValueError):download.download({'name':'a.gz','size':3,'sha256':'0'*64,'download_url':'https://example.test/a'},d,False)
   self.assertEqual(p.read_bytes(),b'old');self.assertFalse((Path(d)/'a.gz.part').exists())
 def test_import_count_mismatch_rolls_back(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'a.jsonl.gz';db=Path(d)/'db.sqlite'
   with gzip.open(p,'wt') as f:f.write(json.dumps({'canonical_id':'one'})+'\n')
   with self.assertRaises(ValueError):download.import_jsonl(p,db,2)
   with sqlite3.connect(db) as c:self.assertEqual(c.execute('select count(*) from corpus_records').fetchone()[0],0)
   self.assertEqual(download.import_jsonl(p,db,1),1)
 def test_private_token_never_sent_to_untrusted_host(self):
  with tempfile.TemporaryDirectory() as d,patch('download.token') as t:
   with self.assertRaises(ValueError):download.download({'name':'x','size':0,'sha256':'','api_url':'https://example.test/x'},d,True)
   t.assert_not_called()
if __name__=='__main__':unittest.main()
