#!/usr/bin/env python3
"""Opt-in GEAR Office worker. Server messages select local preset IDs only."""
import argparse
import getpass
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT.parent / 'output'
REPORTS = OUT / 'mouse-benchmarks'
CACHE = OUT / 'abc-check'
ABC1 = OUT / 'abc1'
PROTOTYPE = 'https://prototype-xr.onrender.com'
CATALOG = {item['id']: item for item in json.loads((HERE/'catalog.json').read_text())}
PYTHON = [sys.executable, '-B', '-u']
INTERVAL = 10
MAX_SECONDS = 24 * 3600
# Office declares a job lost after 90 seconds of silence. Ride out shorter gaps.
PATIENCE = 75
# An idle worker waits this long for Office to come back before it stops.
IDLE_PATIENCE = 30 * 60
TRANSIENT_STATUS = {408, 425, 429, 500, 502, 503, 504}


class Terminated(KeyboardInterrupt):
    """Raised for SIGTERM and SIGHUP, so a closed terminal stops the job like Ctrl+C."""


def transient(error):
    """True for a dropped connection, a timeout or a gateway error. Never for a refusal."""
    if isinstance(error, HTTPError):
        return error.code in TRANSIENT_STATUS
    return isinstance(error, (OSError, json.JSONDecodeError))


def deliver(send, payload, patience=PATIENCE, pause=time.sleep):
    """Send a finished result, retrying brief outages. Office refuses it once the job is lost."""
    start, delay = time.monotonic(), 2
    while True:
        try:
            return send('result', payload)
        except (OSError, ValueError) as error:
            if not transient(error) or time.monotonic() - start + delay > patience:
                raise
        pause(delay)
        delay = min(delay * 2, 15)


def previous_knn():
    """Trees require a complete local split for BOTH mice, never a partial run."""
    for run in sorted(REPORTS.glob('*-knn-panel'), reverse=True):
        try:
            if all((folder/'scores.csv').is_file() and json.loads(
                    (folder/'run.json').read_text()).get('complete') is True
                   for folder in [run/'abc1', run/'abc2']):
                return run
        except (OSError, ValueError, AttributeError):
            continue
    raise ValueError('Run ml-knn on this computer first.')


def command(preset, log_dir):
    # Never evaluate CLI options, URLs, filenames or commands from the server.
    if preset not in CATALOG:
        raise ValueError('Unknown preset.')
    modules = []
    required = []
    matrices = []
    browser = False
    if preset == 'ml-smoke':
        cmd = PYTHON + ['office/knn_smoke.py']
    elif preset == 'ids-test':
        cmd = ['node', '--test', 'tests/mouse-cells.test.mjs',
               'tests/mouse-cell-expression.test.mjs', 'protooype/tests/abc1.test.mjs',
               'protooype/tests/abc2-stream.test.mjs']
    elif preset == 'ids-projection':
        cmd = ['node', '--test'] + [f'protooype/tests/mouse-projection-{part}.test.mjs'
                                    for part in ('input', 'math', 'panel')]
    elif preset == 'ids-local-1':
        cmd = PYTHON + ['protooype/scripts/audit_abc1.py', '--cache', str(ABC1)]
        required = [ABC1/'coords.csv', ABC1/'cells.csv']
        modules = ['numpy', 'pandas']
        matrices = [1]
    elif preset == 'ids-coordinates':
        required = [CACHE/'coords.csv']
        cmd = PYTHON + ['scripts/audit_mouse_cell_coordinates.py', '--coordinates',
                        str(required[0]), '--output', str(log_dir/'coordinates.json')]
    elif preset in ('ids-local-2', 'ids-picking', 'ids-live-main', 'ids-live-prototype'):
        # The source script can download missing files. Never start it without both CSVs.
        required = [CACHE/'coords.csv', CACHE/'cells.csv']
        cmd = PYTHON + ['scripts/audit_cell_ids.py', '--cache', str(CACHE)]
        if preset != 'ids-local-2':
            cmd.append('--full')
            browser = True
            if preset != 'ids-picking':
                cmd.extend(['--live', preset.split('-')[-1]])
                required.append(ROOT/'scripts/check_live_cells.cjs')
            else:
                required.append(ROOT/'scripts/check_cell_ids.cjs')
    elif preset in ('ids-live-1', 'ids-grid-1', 'ids-grid-2'):
        browser = True
        if preset == 'ids-live-1':
            cmd = ['node', 'protooype/scripts/check-abc1.cjs', PROTOTYPE]
        else:
            cmd = ['node', 'protooype/scripts/check-grid-stream.cjs', PROTOTYPE, preset[-1]]
    elif preset.startswith('ml-'):
        modules = ['numpy', 'scipy']
        if preset == 'ml-test':
            cmd = PYTHON + ['scripts/test_benchmark_mouse.py']
        elif preset == 'ml-panel-test':
            modules += ['h5py', 'xgboost']
            cmd = PYTHON + ['-m', 'unittest', 'test_mouse_gaussian',
                            'test_mouse_tree_panel', 'test_mouse_knn_panel']
            required += [ROOT/'scripts'/f'test_mouse_{script}.py'
                         for script in ('gaussian', 'tree_panel', 'knn_panel')]
        elif preset in ('ml-knn', 'ml-gaussian', 'ml-trees'):
            matrices = [1, 2]
            script = 'tree' if preset == 'ml-trees' else preset[3:]
            cmd = PYTHON + [f'scripts/mouse_{script}_panel.py', '--workers', '2']
            if script == 'tree':
                modules.append('xgboost')
                cmd += ['--knn', str(previous_knn())]
        else:
            cmd = PYTHON + ['scripts/benchmark_mouse.py']
            if preset == 'ml-live-main':
                cmd += ['--live', 'main']
            else:
                cmd += ['--live' if preset.startswith('ml-live-') else '--local',
                        'prototype', '--genes', 'all', '--cell-type', 'class']
                transfer = {'transfer': '--cross-specimen', 'hybrid': '--hybrid',
                            'graph': '--graph', 'sage': '--graphsage', 'gat': '--gat',
                            'seeds': '--gat', 'hurdle': '--hurdle'}
                if preset[3:] in transfer:
                    matrices = [1, 2]
                    cmd += [transfer[preset[3:]], '--radius', '300']
                    if preset in ('ml-seeds', 'ml-hurdle'):
                        cmd += ['--seeds', '42', '43', '44', '45', '46']
                else:
                    _, kind, ds = preset.split('-')
                    if ds not in ('1', '2'):
                        raise ValueError('Unknown specimen.')
                    cmd += ['--dataset', ds]
                    if kind in ('random', 'block'):
                        cmd += ['--adaptive']
                    if kind == 'block':
                        cmd += ['--block-um', '100']
                    if kind in ('block', 'sections', 'labels', 'excluded'):
                        cmd += ['--cross-section-um', '300']
                    if kind == 'sections':
                        cmd += ['--holdout-sections']
                    elif kind == 'labels':
                        cmd += ['--label-audit']
                    elif kind == 'excluded':
                        cmd += ['--full-panel']
                        matrices = [int(ds)]
                    elif kind not in ('block', 'random', 'live'):
                        raise ValueError('Unknown benchmark.')
    else:
        raise ValueError('Unsupported preset.')
    if matrices:
        if sys.version_info < (3, 11):
            raise ValueError('Python 3.11+ required for matrix checksums.')
        modules.append('h5py')
        for ds in matrices:
            directory = ABC1 if ds == 1 else OUT/'abc-storage/source'
            required.append(directory/f'Zhuang-ABCA-{ds}-log2.h5ad')
    for path in [ROOT/f for f in cmd if f.endswith(('.py', '.mjs', '.cjs'))] + required:
        if not path.is_file():
            raise ValueError(f'Missing {path}')
    for module in modules:
        if not importlib.util.find_spec(module):
            raise ValueError(f'Missing Python package {module}')
    if (cmd[0] == 'node' or browser) and not shutil.which('node'):
        raise ValueError('Node.js required.')
    if browser:
        playwright = os.environ.get('GEAR_PLAYWRIGHT')
        if not ((ROOT/'node_modules/playwright').is_dir()
                or (playwright and Path(playwright).is_absolute() and Path(playwright).is_dir())):
            raise ValueError('Install Playwright and Chrome or set GEAR_PLAYWRIGHT.')
    return cmd


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def client(url, token):
    parsed = urlsplit(url)
    local = parsed.hostname in ('127.0.0.1', 'localhost', '::1')
    if (not parsed.hostname or parsed.username is not None or parsed.query or parsed.fragment
            or parsed.path not in ('', '/') or '\\' in url or any(c.isspace() for c in url)
            or not (parsed.scheme == 'https' or (local and parsed.scheme == 'http'))):
        raise ValueError('Use a trusted HTTPS office origin without path or credentials.')
    opener = build_opener(NoRedirect())

    def send(endpoint, payload):
        request = Request(url.rstrip('/') + '/api/' + endpoint,
                          data=json.dumps(payload).encode(),
                          headers={'Authorization': 'Bearer ' + token,
                                   'Content-Type': 'application/json'})
        with opener.open(request, timeout=12) as response:
            body = response.read(65536)
        answer = json.loads(body) if body else {}
        if not isinstance(answer, dict):
            raise ValueError('Unexpected response.')
        return answer
    return send


def stop(process):
    if process.poll() is not None:
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()
    except ProcessLookupError:
        process.wait()


def metrics(log):
    """Extract counts only. Never forward paths, traceback text, IDs or raw records."""
    with log.open('rb') as f:
        text = f.read(65536).decode(errors='replace')
    checks = [(r'Ran (\d{1,6}) tests? in ', 'tests'), (r'(?m)^[#ℹ] pass (\d{1,6})', 'tests passed'),
              (r'"mismatches": (\d{1,9})', 'mismatches'),
              (r'([\d,]{1,12}) cells verified', 'cells verified'),
              (r'Checked ([\d,]{1,12}) IDs', 'IDs checked'),
              (r'"matched_binary_records": (\d{1,9})', 'cells matched')]
    results = [f'{match[1]} {label}' for pattern, label in checks
               if (match := re.search(pattern, text))]
    return ', '.join(results)


def perform(task, device, send):
    preset = task.get('preset')
    if preset not in device['allowed'] or not isinstance(task.get('id'), str) or not task['id']:
        raise ValueError('Office requested a job outside this computer’s permission.')
    directory = OUT/'office-runs'
    directory.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix=preset + '-', dir=directory))
    log = work/'run.log'
    args = command(preset, work)
    env = os.environ.copy()
    if preset == 'ml-panel-test':
        env['PYTHONPATH'] = os.pathsep.join(filter(None, [
            str(ROOT / 'scripts'), env.get('PYTHONPATH')]))
    for key in ('GEAR_WORKER_TOKEN', 'PYTHONOPTIMIZE', 'ABC_SCREEN', 'NODE_OPTIONS'):
        env.pop(key, None)
    for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS'):
        env[key] = '1'
    print(f'Running {preset}. Local log: {log}', flush=True)

    def done(status, summary):
        # Keep the outcome beside the log, so it survives a failed upload.
        try:
            (work/'result.json').write_text(json.dumps(
                dict(preset=preset, jobId=task['id'], status=status, summary=summary)))
        except OSError:
            pass
        return status, summary

    start = last_contact = time.monotonic()
    with log.open('wb') as output:
        proc = subprocess.Popen(args, env=env, cwd=ROOT, stdin=subprocess.DEVNULL,
                                stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            while proc.poll() is None:
                try:
                    proc.wait(timeout=INTERVAL)
                except subprocess.TimeoutExpired:
                    if time.monotonic() - start >= MAX_SECONDS:
                        return done('cancelled', '24-hour limit reached')
                    try:
                        answer = send('heartbeat', dict(device, jobId=task['id']))
                    except (OSError, ValueError) as error:
                        # One slow or failed check-in must not end a long run.
                        if not transient(error):
                            raise
                        if time.monotonic() - last_contact > PATIENCE:
                            return done('failed', 'Lost contact with Office. Run stopped.')
                        print('Office did not answer. Still running and retrying.', flush=True)
                        continue
                    last_contact = time.monotonic()
                    if answer.get('cancel'):
                        return done('cancelled', 'Cancelled through Office')
        finally:
            stop(proc)
    elapsed = round(time.monotonic() - start, 1)
    if proc.returncode:
        return done('failed', f'Exit {proc.returncode} after {elapsed}s. See local log.')
    detail = metrics(log)
    if preset == 'ml-smoke':
        detail = 'Synthetic KNN fixture verified'
    return done('passed', f'Completed in {elapsed}s' + (f' · {detail}' if detail else ''))


def serve(send, name, allowed, once, team=False):
    device = dict(id=str(uuid.uuid4()), name=name, compute=bool(allowed), allowed=allowed, team=team)
    if allowed:
        device['cores'] = os.cpu_count() or 1
        try:
            ram = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES')
            if ram > 0:
                device['memoryGB'] = round(ram / 2**30, 1)
        except (ValueError, OSError):
            pass
    connected = waiting = False
    last_contact = time.monotonic()
    while True:
        try:
            answer = send('heartbeat', device)
        except (OSError, ValueError) as error:
            # Office sleeps and redeploys. Wait for it once connected; fail fast on a refusal.
            if (not connected or once or not transient(error)
                    or time.monotonic() - last_contact > IDLE_PATIENCE):
                raise
            if waiting is False:
                print('Office is not answering. Waiting for it to return.', flush=True)
            waiting = True
            time.sleep(INTERVAL)
            continue
        last_contact, waiting = time.monotonic(), False
        if not connected:
            print('Connected as', name, '·', ', '.join(allowed) or 'presence only', flush=True)
            connected = True
        task = answer.get('job')
        if task and isinstance(task, dict):
            try:
                if answer.get('cancel'):
                    status, summary = 'cancelled', 'Cancelled before launch'
                else:
                    status, summary = perform(task, device, send)
            except (ValueError, OSError) as error:
                if isinstance(error, HTTPError):
                    raise
                print('Local error:', error, file=sys.stderr)
                status, summary = 'failed', 'Worker unavailable. Check local prerequisites.'
            except KeyboardInterrupt:
                try:
                    send('result', dict(id=device['id'], jobId=task['id'], status='cancelled',
                                        summary='Stopped on computer'))
                except (OSError, ValueError):
                    pass
                raise
            print(status, summary, flush=True)
            deliver(send, dict(id=device['id'], jobId=task['id'], status=status, summary=summary))
        if once:
            return
        time.sleep(INTERVAL)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', help='Trusted HTTPS origin of GEAR Office')
    parser.add_argument('--name', help='Display alias for this device')
    parser.add_argument('--allow', default='', help='Comma-separated local preset IDs. Default: presence only.')
    parser.add_argument('--list', action='store_true', help='Print available preset names and exit')
    parser.add_argument('--check', action='store_true', help='Check files and dependencies offline')
    parser.add_argument('--all-available', action='store_true', help='Allow all checks that pass local preflight, including network checks')
    parser.add_argument('--team', action='store_true', help='Let connected members request allowed checks while this worker is online')
    parser.add_argument('--once', action='store_true', help='Check in once and finish at most one job')
    args = parser.parse_args()
    if args.list:
        for preset, item in CATALOG.items():
            print(preset, '[web]' if item['network'] else '[local]', item['title'])
        return
    allowed = list(dict.fromkeys(x.strip() for x in args.allow.split(',') if x.strip()))
    if args.all_available:
        if allowed:
            parser.error('Choose --allow or --all-available')
        for preset in CATALOG:
            try:
                command(preset, OUT)
                allowed.append(preset)
            except ValueError:
                continue
        if not allowed:
            parser.error('No checks available')
    for preset in allowed or (list(CATALOG) if args.check else []):
        try:
            command(preset, OUT)
            print(preset, '·', CATALOG[preset]['description'])
        except ValueError as error:
            if args.check and not allowed:
                print(preset, '· unavailable:', error)
            else:
                parser.error(f'{preset}: {error}')
    if args.check:
        return
    if not args.url or not args.name or not args.name.strip():
        parser.error('--url and --name are required')
    if os.name != 'posix':
        parser.error('Run on macOS or Linux, including WSL.')
    token = os.environ.pop('GEAR_WORKER_TOKEN', None) or getpass.getpass('Worker token: ')
    if not token:
        parser.error('A worker token is required.')
    def terminate(*_):
        raise Terminated

    # A closed terminal or dropped SSH session sends SIGHUP. Stop the job with the worker.
    for number in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(number, terminate)
    serve(client(args.url, token), args.name.strip(), allowed, args.once, args.team)


if __name__ == '__main__':
    try:
        main()
    except Terminated:
        sys.exit(1)
    except KeyboardInterrupt:
        print('Disconnected.')
    except (ValueError, OSError) as exc:
        sys.exit(f'Worker stopped. Check office connection or credentials. {exc}')
