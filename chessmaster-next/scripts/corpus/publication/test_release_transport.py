import importlib
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

with patch('subprocess.check_output',return_value='test-token'):
    github=importlib.import_module('github_release')


class ReleaseTransportTests(unittest.TestCase):
    def test_metadata_uses_cli_without_authorization_argument(self):
        result=SimpleNamespace(returncode=0,stdout='{"id":7}',stderr='')
        with patch.object(github.subprocess,'run',return_value=result) as run:
            response=github.request('POST','https://api.github.com/repos/o/r/releases',json={'tag_name':'test'})
        self.assertEqual(response.json(),{'id':7})
        command=run.call_args.args[0]
        self.assertEqual(command[-2:],['--input','-'])
        self.assertNotIn('test-token',' '.join(command))
        self.assertEqual(json.loads(run.call_args.kwargs['input']),{'tag_name':'test'})

    def test_upload_uses_file_input_and_strips_auth_header(self):
        result=SimpleNamespace(returncode=0,stdout='{"size":1}',stderr='')
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'asset';path.write_bytes(b'x')
            with path.open('rb') as stream,patch.object(github.subprocess,'run',return_value=result) as run:
                github.request('POST','https://uploads.github.com/repos/o/r/releases/1/assets',params={'name':'a b'},headers={'Authorization':'Bearer secret','Content-Type':'application/octet-stream'},data=stream)
            command=run.call_args.args[0]
            self.assertIn(str(path),command)
            self.assertIn('name=a+b',command[4])
            self.assertNotIn('secret',' '.join(command))

    def test_existing_asset_digest_mismatch_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'asset';path.write_bytes(b'x')
            with self.assertRaises(RuntimeError):
                github.upload({},path,existing={'asset':{'size':1,'digest':'sha256:wrong'}})


if __name__=='__main__':unittest.main()
