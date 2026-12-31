"""Offline tests. No contacts with Discord or Render."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import setup_discord as setup

GUILD = "123456789012345678"
BOT = "223456789012345678"


class MockDiscord:
    def __init__(self):
        self.channels = []
        self.hooks = {}
        self.writes = 0

    def __call__(self, path, data=None):
        if data is not None:
            self.writes += 1
        if path == "/users/@me":
            return {"id": BOT, "bot": True, "username": "gear"}
        if path == "/guilds/" + GUILD:
            return {"id": GUILD, "name": "Lab"}
        if path == "/guilds/" + GUILD + "/channels":
            if data is None:
                return self.channels
            channel = dict(data, id=str(int(GUILD)+self.writes), guild_id=GUILD)
            self.channels.append(channel)
            return channel
        if path.endswith("/webhooks"):
            channel = path.split("/")[2]
            hooks = self.hooks.setdefault(channel, [])
            if data is None:
                return hooks
            hook = dict(data, type=1, user={"id": BOT}, id=str(int(BOT)+self.writes),
                        channel_id=channel, token="fake-only")
            hooks.append(hook)
            return hook
        raise AssertionError(path)


class DiscordSetupTest(unittest.TestCase):
    def setUp(self):
        self.api = MockDiscord()
        self.messages = StringIO()
        context = redirect_stdout(self.messages)
        context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)

    def execute(self, reply=GUILD):
        return setup.provision(self.api, GUILD, lambda _: reply)

    def test_confirm_private_reuse_and_export(self):
        self.assertIsNone(self.execute("no"))
        self.assertEqual(self.api.writes, 0)
        values = self.execute()
        self.assertEqual(len(values), 5)
        self.assertEqual(values, self.execute())
        self.assertEqual(self.api.writes, 10)
        self.assertIn("Lab", self.messages.getvalue())
        self.assertNotIn("fake-only", self.messages.getvalue())
        for channel in self.api.channels:
            self.assertEqual(channel["permission_overwrites"][0]["deny"], "1024")
        with tempfile.TemporaryDirectory() as home, patch.object(Path, "home", return_value=Path(home)):
            first = Path(setup.export(values))
            second = Path(setup.export(values))
            self.assertNotEqual(first, second)
            self.assertEqual(first.parent, Path(home).resolve())
            self.assertEqual(first.stat().st_mode & 0o777, 0o600)
            self.assertEqual(first.read_text().splitlines(), values)
        with patch.object(Path, "home", return_value=Path(setup.__file__).parent):
            with self.assertRaises(setup.SetupError):
                setup.output_dir()

    def test_conflicting_channels_and_hooks(self):
        self.execute()
        self.api.channels.append(self.api.channels[0])
        with self.assertRaises(setup.SetupError):
            self.execute()
        self.api.channels.pop()
        ch = self.api.channels[0]
        ch["permission_overwrites"][0]["deny"] = "0"
        with self.assertRaises(setup.SetupError):
            self.execute()
        ch["permission_overwrites"][0]["deny"] = "1024"
        self.api.hooks[ch["id"]][0]["user"]["id"] = GUILD
        with self.assertRaises(setup.SetupError):
            self.execute()
        self.assertEqual(self.api.writes, 10)

    def test_existing_unrelated_channel_and_bad_id(self):
        self.api.channels.append({"name":"site-status","type":2})
        with self.assertRaises(setup.SetupError):
            self.execute()
        with self.assertRaises(setup.SetupError):
            setup.provision(self.api, "not an id")
        self.assertEqual(self.api.writes, 0)


if __name__ == "__main__":
    unittest.main()
