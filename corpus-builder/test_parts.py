import unittest
from unittest.mock import patch
import parts as p


class Planning(unittest.TestCase):
    def setUp(self):
        self.a = p.CFG['evals']['archived']
        self.ms = [dict(tag='corpus-games-'+m+'-a1',month=m) for m in sorted(p.CFG['games']['known'])]
        self.meta = dict(size=self.a['bytes'],etag='"v1"',url=p.CFG['evals']['url'])

    def plan(self, sha):
        with patch.object(p,'head',return_value=self.meta), patch.object(p,'ask') as ask:
            ask.return_value.read.return_value = (sha+'  lichess_db_eval.jsonl.zst\n').encode()
            return p.evals(self.ms)

    def test_unchanged(self):
        self.assertEqual(self.plan(self.a['sha256'])['tag'],'corpus-evals-20261202-a1-2610-2611')

    def test_changed_same_size(self):
        a = self.plan(self.a['sha256'])
        b = self.plan('1'*64)
        self.assertNotEqual(a['tag'],b['tag'])
        self.assertNotEqual(a['key'],b['key'])

    def test_size_change(self):
        self.meta['size'] += 1
        with self.assertRaises(ValueError): self.plan(self.a['sha256'])
        self.assertEqual(self.plan('2'*64)['sha256'],'2'*64)

    def test_no_checksum(self):
        with self.assertRaises(ValueError): self.plan('')

    def test_ambiguous(self):
        with self.assertRaises(ValueError): p.digest(('a'*64+'  file\n')*2,'file')

    def test_missing_etag(self):
        self.meta['etag']=''
        with self.assertRaises(ValueError): self.plan('3'*64)

    def test_correction(self):
        a=self.plan(self.a['sha256'])
        self.ms[0]['tag']+='-correction'
        self.assertNotEqual(a['tag'],self.plan(self.a['sha256'])['tag'])

    def test_retention_and_recovery(self):
        ms = [dict(month=str(i),tag='game-'+str(i),sha256='f'*64,url='fixture') for i in range(5)]
        have = [m['tag'] for m in ms]+['eval']
        with patch.object(p,'releases',return_value=have), patch.object(p,'months',return_value=ms), \
                patch.object(p,'evals',return_value=dict(keys=have[2:5],tag='eval')) as ev, \
                patch.object(p,'deployed',return_value=have) as live, patch.object(p,'head') as head:
            result=p.plan()
            ev.assert_called_with(ms[-3:])
            self.assertEqual(result['archive'],have[:-1])
            self.assertFalse(result['publish'])
            live.return_value=have[:-1]
            self.assertTrue(p.plan()['publish'])
            head.assert_not_called()

    def choose(self, have, live):
        ms = [dict(tag='corpus-games-'+x) for x in ('10','11','12')]
        with patch.object(p,'releases',return_value=have), patch.object(p,'months',return_value=ms), \
                patch.object(p,'evals',return_value=dict(tag='corpus-evals-new')), \
                patch.object(p,'deployed',return_value=live) as ask, patch('sys.stderr'):
            return p.choose(), ask.called

    def test_choose_complete(self):
        new = ['corpus-games-10','corpus-games-11','corpus-games-12','corpus-evals-new']
        self.assertEqual(self.choose(['corpus-site-2','corpus-site-1']+new,[]),(['corpus-site-2']+new,False))

    def test_choose_while_building(self):
        live = ['corpus-games-10','corpus-games-11','corpus-evals-old']
        have = ['corpus-site-2','corpus-site-1']+live
        for built in ([],['corpus-games-12'],['corpus-evals-new']):
            self.assertEqual(self.choose(have+built,['corpus-site-1']+live),(['corpus-site-2']+live,True))

    def test_choose_never_mixes(self):
        live = ['corpus-games-10','corpus-games-11','corpus-evals-old']
        have = ['corpus-site-1']+live
        for bad in ([],live[:2],live[2:],live+['corpus-evals-new'],live+['other'],live+['corpus-games-09']):
            with self.assertRaises(ValueError): self.choose(have,['corpus-site-1']+bad)

    def test_puzzle_noop(self):
        with patch.object(p,'snapshot',return_value={'sha256':'a'*64}),patch.object(p,'releases',return_value=[]) as have:
            first=p.puzzles([])
            self.assertTrue(first['build'])
            have.return_value=[first['tag']]
            self.assertFalse(p.puzzles([])['build'])
            self.assertTrue(p.puzzles([])['publish'])
            self.assertFalse(p.puzzles(have.return_value)['publish'])


if __name__ == '__main__': unittest.main()
