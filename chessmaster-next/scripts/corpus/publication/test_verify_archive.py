import fcntl
import hashlib
import json
import runpy
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock,patch

import github_release
from verify_archive import check_coverage,stream_sha256

PARTS=[b'abcd',b'ef']


def manifest():
    chunks=[];start=0
    for order,data in enumerate(PARTS):
        chunks.append({'name':'x.part-%05d'%order,'order':order,'start':start,'end':start+len(data)-1,'size':len(data),'sha256':hashlib.sha256(data).hexdigest()})
        start+=len(data)
    return {'chunks':chunks,'total_chunks':len(PARTS),'total_original_size':start}


class VerifyArchiveTests(unittest.TestCase):
    def test_whole_hash_matches_concatenation(self):
        self.assertEqual(stream_sha256(manifest(),lambda a:[PARTS[a['order']]]),hashlib.sha256(b'abcdef').hexdigest())

    def test_interrupted_part_is_retried_without_double_hashing(self):
        calls=[]
        def blocks(a):
            calls.append(a['order'])
            if calls==[0]:
                yield b'ab';raise OSError('connection lost')
            yield PARTS[a['order']]
        self.assertEqual(stream_sha256(manifest(),blocks,pause=lambda s:None),hashlib.sha256(b'abcdef').hexdigest())
        self.assertEqual(calls,[0,0,1])

    def test_corrupted_or_missing_part_fails(self):
        for bad in (b'XXXX',b''):
            with self.assertRaises(ValueError):
                stream_sha256(manifest(),lambda a:[bad],pause=lambda s:None)

    def test_gap_overlap_duplicate_and_missing_are_rejected(self):
        for change in (lambda m:m['chunks'][1].update(start=5,end=6),lambda m:m['chunks'][1].update(start=3,end=4),lambda m:m['chunks'][1].update(name='x.part-00000'),lambda m:m['chunks'].pop(),lambda m:m['chunks'].reverse()):
            value=manifest();change(value)
            with self.assertRaises(ValueError):check_coverage(value)


class TransferSafetyTests(unittest.TestCase):
    def run_tool(self,work,remote,uploads):
        value=manifest()
        value.update(source='https://example.invalid/x',source_id='x',validator='v',chunk_size=4,chunks=value['chunks'][:1],complete=False)
        value.pop('total_chunks')
        (work/'x-chunks.json').write_text(json.dumps(value))
        probe=Mock(status_code=206,headers={'Content-Range':'bytes 0-0/6','ETag':'v'},content=b'a')
        argv=['range_upload.py','--source-id','x','--url','https://example.invalid/x','--work',str(work)]
        with patch.object(sys,'argv',argv),patch('requests.get',return_value=probe),patch.object(github_release,'release',return_value={'html_url':'u'}),patch.object(github_release,'assets',return_value=remote),patch.object(github_release,'upload',uploads),patch('shutil.disk_usage',return_value=Mock(free=0)):
            runpy.run_path(str(Path(__file__).with_name('range_upload.py')))

    def test_verified_part_is_not_reuploaded_and_disk_reserve_holds(self):
        first=manifest()['chunks'][0]
        remote={first['name']:{'size':4,'digest':'sha256:'+first['sha256']}}
        uploads=Mock()
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(RuntimeError,'Disk reserve'):self.run_tool(Path(tmp),remote,uploads)
        uploads.assert_not_called()

    def test_receipt_without_matching_remote_asset_stops(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(AssertionError,'Receipt'):self.run_tool(Path(tmp),{},Mock())

    def test_second_worker_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            with (Path(tmp)/'.range-upload.lock').open('a') as held:
                fcntl.flock(held,fcntl.LOCK_EX|fcntl.LOCK_NB)
                with self.assertRaises(BlockingIOError):self.run_tool(Path(tmp),{},Mock())


if __name__=='__main__':unittest.main()
