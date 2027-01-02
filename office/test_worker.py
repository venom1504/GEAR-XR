"""Offline tests: python3 -B office/test_worker.py."""
import contextlib
import io
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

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

    def run_job(self, answers, waits, polls, **constants):
        """Run one fake job whose check-ins return or raise the given answers in order."""
        device = {'allowed': ['ml-smoke']}
        task = {'id': 'abc', 'preset': 'ml-smoke'}
        fake = Mock()
        fake.returncode = 0
        fake.poll.side_effect = polls
        fake.wait.side_effect = waits
        replies = iter(answers)

        def post(route, body):
            reply = next(replies)
            if isinstance(reply, Exception):
                raise reply
            return reply

        with TemporaryDirectory() as tmp, patch.object(worker, 'OUT', Path(tmp)), \
                patch.multiple(worker, INTERVAL=worker.INTERVAL, **constants), \
                patch.object(worker.subprocess, 'Popen', return_value=fake), \
                patch.object(worker.os, 'killpg') as terminate, \
                contextlib.redirect_stdout(io.StringIO()):
            outcome = worker.perform(task, device, post)
            saved = list(Path(tmp).glob('office-runs/*/result.json'))
            record = worker.json.loads(saved[0].read_text()) if saved else None
        return outcome, terminate, record

    def test_one_missed_check_in_does_not_end_the_run(self):
        timeout = subprocess.TimeoutExpired('test', 10)
        for failure in (URLError('timed out'), TimeoutError(),
                        HTTPError('https://office', 502, 'Bad Gateway', None, None)):
            with self.subTest(failure=type(failure).__name__):
                (status, summary), terminate, record = self.run_job(
                    [failure, {}], [timeout, timeout, 0], [None, None, None, 0, 0])
                self.assertEqual(status, 'passed')
                terminate.assert_not_called()
                self.assertEqual(record['status'], 'passed')
                self.assertEqual(record['jobId'], 'abc')

    def test_long_silence_stops_the_run_and_says_why(self):
        timeout = subprocess.TimeoutExpired('test', 10)
        (status, summary), terminate, record = self.run_job(
            [URLError('down')], [timeout, 0], [None, None, None], PATIENCE=-1)
        self.assertEqual((status, summary), ('failed', 'Lost contact with Office. Run stopped.'))
        terminate.assert_called_once()
        self.assertEqual(record['status'], 'failed')

    def test_refusal_is_never_retried(self):
        timeout = subprocess.TimeoutExpired('test', 10)
        with self.assertRaises(HTTPError):
            self.run_job([HTTPError('https://office', 403, 'Forbidden', None, None)],
                         [timeout, 0], [None, None, None])

    def test_transient_errors_are_told_apart_from_refusals(self):
        def http(code):
            return HTTPError('https://office', code, 'x', None, None)
        for error in (URLError('reset'), TimeoutError(), ConnectionResetError(), http(502),
                      http(503), http(429), worker.json.JSONDecodeError('x', 'y', 0)):
            self.assertTrue(worker.transient(error), error)
        for error in (http(401), http(403), http(404), http(409), ValueError('Unexpected response.')):
            self.assertFalse(worker.transient(error), error)

    def test_result_delivery_retries_brief_outages_only(self):
        calls = []

        def flaky(route, body):
            calls.append(route)
            if len(calls) < 3:
                raise URLError('down')
            return {'ok': True}

        pauses = []
        self.assertEqual(worker.deliver(flaky, {'jobId': 'abc'}, pause=pauses.append), {'ok': True})
        self.assertEqual(calls, ['result'] * 3)
        self.assertEqual(pauses, [2, 4])

        def refused(route, body):
            calls.append('refused')
            raise HTTPError('https://office', 409, 'Conflict', None, None)

        with self.assertRaises(HTTPError):
            worker.deliver(refused, {}, pause=pauses.append)
        self.assertEqual(calls.count('refused'), 1)

        def down(route, body):
            raise URLError('down')

        with self.assertRaises(URLError):
            worker.deliver(down, {}, patience=5, pause=pauses.append)

    def test_idle_worker_waits_for_office_but_stops_on_refusal(self):
        replies = iter([{}, URLError('asleep'), HTTPError('https://office', 401, 'x', None, None)])
        seen = []

        def post(route, body):
            seen.append(route)
            reply = next(replies)
            if isinstance(reply, Exception):
                raise reply
            return reply

        with patch.object(worker.time, 'sleep'), contextlib.redirect_stdout(io.StringIO()) as out:
            with self.assertRaises(HTTPError):
                worker.serve(post, 'Lab laptop', [], False)
        self.assertEqual(seen, ['heartbeat'] * 3)
        self.assertIn('Waiting for it to return', out.getvalue())
        # Before the first successful check-in, a bad address or key still fails at once.
        with self.assertRaises(URLError):
            worker.serve(lambda *_: (_ for _ in ()).throw(URLError('no route')), 'Lab', [], False)


if __name__ == '__main__':
    unittest.main()
