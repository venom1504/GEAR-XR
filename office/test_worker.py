"""Offline tests: python3 -B office/test_worker.py."""
import contextlib
import io
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import worker


class WorkerTests(unittest.TestCase):
    def test_presence_only_rejects_jobs(self):
        with patch.object(worker.subprocess, 'Popen') as spawn:
            with self.assertRaises(ValueError):
                worker.perform({'id': 'task', 'preset': 'ml-smoke'},
                               {'allowed': []}, None)
            spawn.assert_not_called()

    def test_remote_fields_ignored_and_office_receives_no_raw_output(self):
        seen = []
        def post(route, body):
            seen.append((route, body))
            if route == 'heartbeat':
                return {'job': {'id': 'abc', 'preset': 'ml-smoke',
                                'command': 'invalid', 'args': ['--not-a-real-flag']}}
            return {'ok': True}

        with TemporaryDirectory() as tmp, patch.object(worker, 'OUT', Path(tmp)), \
                patch.dict(os.environ, GEAR_WORKER_TOKEN='do-not-forward'), \
                patch.object(worker.subprocess, 'Popen', wraps=subprocess.Popen) as start, \
                contextlib.redirect_stdout(io.StringIO()):
            worker.serve(post, 'Lab laptop', ['ml-smoke'], True)
            self.assertEqual(start.call_args.args[0], worker.PYTHON + ['office/knn_smoke.py'])
            self.assertNotIn('GEAR_WORKER_TOKEN', start.call_args.kwargs['env'])
            self.assertEqual([route for route, _ in seen], ['heartbeat', 'result'])
            self.assertEqual(seen[0][1]['id'], seen[1][1]['id'])
            self.assertEqual(seen[1][1]['status'], 'passed')
            self.assertNotIn(tmp, repr(seen))
            self.assertNotIn('do-not-forward', repr(seen))

    def test_fail_closed_on_unknown_jobs_and_missing_files(self):
        with self.assertRaises(ValueError):
            worker.command('../../run', worker.OUT)
        with TemporaryDirectory() as tmp, patch.object(worker, 'CACHE', Path(tmp)):
            with self.assertRaisesRegex(ValueError, 'coords.csv'):
                worker.command('ids-live-main', worker.OUT)

    def test_preset_map(self):
        with patch.object(Path, 'is_file', return_value=True), \
                patch.object(Path, 'is_dir', return_value=True), \
                patch.object(worker, 'previous_knn', return_value=Path('previous-knn')), \
                patch.object(worker.importlib.util, 'find_spec', return_value=True), \
                patch.object(worker.shutil, 'which', return_value='node'), \
                patch.object(worker.sys, 'version_info', (3, 12)):
            for key, item in worker.CATALOG.items():
                with self.subTest(key=key):
                    cmd = worker.command(key, worker.OUT)
                    self.assertIn(cmd[0], ('node', worker.sys.executable))
                    self.assertEqual(item['network'], '--live' in cmd or worker.PROTOTYPE in cmd)

    def test_reject_insecure_or_malformed_office(self):
        for origin in ['http://example.org', 'https://user@host', 'https://host/a',
                       'http://localhost.extra', 'https://host?key=x']:
            with self.assertRaises(ValueError):
                worker.client(origin, 'key')
        self.assertIsNone(worker.NoRedirect().redirect_request(None))

    def test_cancellation_stops_process(self):
        device = {'allowed': ['ml-smoke']}
        task = {'id': 'abc', 'preset': 'ml-smoke'}
        fake = Mock()
        fake.poll.return_value = None
        fake.wait.side_effect = [subprocess.TimeoutExpired('test', 10), 0]
        with TemporaryDirectory() as tmp, patch.object(worker, 'OUT', Path(tmp)), \
                patch.object(worker.subprocess, 'Popen', return_value=fake), \
                patch.object(worker.os, 'killpg') as terminate, \
                contextlib.redirect_stdout(io.StringIO()):
            status, summary = worker.perform(task, device, lambda *_: {'cancel': True})
            self.assertEqual(status, 'cancelled')
            terminate.assert_called_once_with(fake.pid, worker.signal.SIGTERM)


if __name__ == '__main__':
    unittest.main()
