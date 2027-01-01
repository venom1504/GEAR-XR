"""Emit Office unittest metadata to collect-checks.mjs, never assertion text."""
import contextlib
import inspect
import json
import os
from pathlib import Path
import sys
import time
import unittest


class Results(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.rows = []

    def startTest(self, test):
        super().startTest(test)
        self.status = "failed"  # Errors and failed subtests must never appear green.
        self.started = time.perf_counter()

    def addSuccess(self, test):
        super().addSuccess(test)
        self.status = "passed"

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        self.status = "skipped"

    def addExpectedFailure(self, test, err):
        super().addExpectedFailure(test, err)
        self.status = "todo"

    def stopTest(self, test):
        elapsed = time.perf_counter() - self.started
        method = inspect.unwrap(getattr(test, test._testMethodName))
        self.rows.append({
            "file": Path(inspect.getsourcefile(method)).resolve().relative_to(Path.cwd()).as_posix(),
            "line": inspect.getsourcelines(method)[1],
            "name": type(test).__qualname__ + "." + test._testMethodName,
            "status": self.status,
            "durationMs": elapsed * 1000,
        })
        super().stopTest(test)


def block_downloads(event, args):
    if event in {"socket.connect", "socket.getaddrinfo", "urllib.Request"}:
        raise RuntimeError("Only offline synthetic checks are allowed")


if __name__ == "__main__":
    with open(os.devnull, "w") as sink, contextlib.redirect_stdout(sink):
        loader = unittest.TestLoader()
        if sys.argv[1:] == ["--ml"]:
            sys.addaudithook(block_downloads)
            suite = unittest.TestSuite([
                loader.discover("scripts", pattern="test_benchmark_mouse.py"),
                loader.discover("scripts", pattern="test_mouse*.py"),
            ])
        else:
            suite = loader.discover(".")
        if loader.errors:
            raise SystemExit(1)
        total = suite.countTestCases()
        result = Results()
        suite.run(result)
        if result.testsRun != total:
            raise SystemExit(1)
    print(json.dumps(dict(rows=result.rows, total=total, success=result.wasSuccessful())))
