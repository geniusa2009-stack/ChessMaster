from datetime import datetime, timezone
import unittest
from unittest.mock import patch
import library_health as h


class Audit(unittest.TestCase):
    now = datetime(2027, 1, 5, 12, 17, tzinfo=timezone.utc)
    name = 'corpus-site-data.yml'

    def test_dates(self):
        self.assertIsNone(h.due(self.now, h.DATES['corpus-cloud.yml']))
        self.assertEqual(h.due(self.now, h.DATES[self.name]).isoformat(),'2027-01-04T03:43:00+00:00')
        self.assertEqual(h.due(self.now.replace(day=7), h.DATES['corpus-cloud.yml']).isoformat(),'2027-01-06T05:23:00+00:00')

    def test_paused(self):
        with patch.object(h,'api',return_value={'state':'disabled_manually'}) as api:
            self.assertEqual(h.inspect(self.name,self.now,True)['result'],'disabled')
            self.assertEqual(api.call_count,1)

    def test_inactive_and_missing(self):
        with patch.object(h,'api',side_effect=[{'state':'disabled_inactivity'}, {}, {'state':'active'}, {'workflow_runs':[]}, {}]) as api:
            self.assertEqual(h.inspect(self.name,self.now,True)['result'],'catch-up dispatched')
            self.assertEqual(api.call_args_list[1].args[-1],'PUT')
            self.assertEqual(api.call_args.args[-1],'ref=main')

    def test_do_not_retry_failed_checks_or_duplicate_work(self):
        for event, result in [('schedule','failure'),('workflow_dispatch','success'),('schedule',None)]:
            run=dict(event=event,created_at='2027-01-04T04:00:00Z',html_url='example',
                     conclusion=result,status='completed' if result else 'in_progress')
            with patch.object(h,'api',side_effect=[{'state':'active'},{'workflow_runs':[run]}]) as api:
                self.assertEqual(h.inspect(self.name,self.now,True)['result'],result or 'in_progress')
                self.assertEqual(api.call_count,2)

    def test_one_infrastructure_recovery(self):
        run = dict(event='schedule',created_at='2027-01-04T04:00:00Z',html_url='example',
                   conclusion='timed_out',status='completed',run_attempt=1)
        for overrides, count in [({},3), ({'event':'workflow_dispatch'},2),
                                 ({'run_attempt':2},2), ({'conclusion':'failure'},2)]:
            with patch.object(h,'api',side_effect=[{'state':'active'},{'workflow_runs':[{**run,**overrides}]},{}]) as api:
                h.inspect(self.name,self.now,True)
                self.assertEqual(api.call_count,count)

    def test_grace_and_read_only(self):
        for when,repair,result in [(self.now.replace(day=4,hour=5),True,'waiting'),(self.now,False,'missing')]:
            with patch.object(h,'api',side_effect=[{'state':'active'},{'workflow_runs':[]}]) as api:
                self.assertEqual(h.inspect(self.name,when,repair)['result'],result)
                self.assertEqual(api.call_count,2)


if __name__ == '__main__':
    unittest.main()
