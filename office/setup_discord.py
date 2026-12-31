"""Create private office channels and export incoming webhooks. No bot runtime required."""
import argparse
import getpass
import http.client
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import warnings

CHANNELS = {
    "SITES": "site-status",
    "RELEASE": "code-updates",
    "IDS": "cell-id-checks",
    "ML": "ml-validation",
    "TEAM": "office-arrivals",
}
VIEW = 1 << 10


class SetupError(Exception):
    pass


def snowflake(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{14,19}", value):
        raise SetupError("Expected a numeric Discord ID.")
    return value


def discord(token):
    if not re.fullmatch(r"[A-Za-z0-9._-]+", token):
        raise SetupError("Use only the bot token, without a Bot prefix.")

    def api(path, payload=None):
        for attempt in range(2):
            conn = http.client.HTTPSConnection("discord.com", timeout=20)
            try:
                conn.request(
                    "POST" if payload is not None else "GET",
                    "/api/v10" + path,
                    json.dumps(payload) if payload is not None else None,
                    {"Authorization": "Bot " + token, "Content-Type": "application/json",
                     "User-Agent": "DiscordBot (https://github.com/venom1504/GEAR-XR, 1.0)"},
                )
                response = conn.getresponse()
                if response.status == 429 and attempt == 0:
                    delay = float(response.getheader("Retry-After", "3"))
                    if 0 < delay <= 15:
                        time.sleep(delay)
                        continue
                if response.status not in (200, 201):
                    raise SetupError(f"Discord returned HTTP {response.status}. Check bot access and retry.")
                return json.loads(response.read())
            finally:
                conn.close()
    return api


def channel_spec(guild, bot, name):
    return {
        "name": name,
        "type": 0,
        "topic": "GEAR-XR Office · " + name,
        "permission_overwrites": [
            {"id": guild, "type": 0, "deny": str(VIEW), "allow": "0"},
            {"id": bot, "type": 1, "allow": str(VIEW), "deny": "0"},
        ],
    }


def check_channel(channel, spec, guild):
    private = any(
        rule.get("id") == guild and int(rule.get("deny", 0)) & VIEW
        for rule in channel.get("permission_overwrites", [])
    )
    if (channel.get("guild_id") != guild or not private
            or any(channel.get(k) != spec[k] for k in ("name", "topic", "type"))):
        raise SetupError(f"Conflicting or non-private channel #{spec['name']}. Check Discord first.")
    return snowflake(channel.get("id"))


def webhook_url(hook, name, channel, bot):
    if (hook.get("type") != 1 or hook.get("channel_id") != channel
            or hook.get("name") != name or (hook.get("user") or {}).get("id") != bot
            or not re.fullmatch(r"[\w-]+", hook.get("token") or "", flags=re.ASCII)):
        raise SetupError("Webhook ownership or token could not be verified. Check Discord first.")
    return "https://discord.com/api/webhooks/" + snowflake(hook.get("id")) + "/" + hook["token"]


def plan(api, guild, bot):
    visible = api(f"/guilds/{guild}/channels")
    items = []
    for key, name in CHANNELS.items():
        spec = channel_spec(guild, bot, name)
        hook_name = "GEAR-XR Office " + key
        matches = [ch for ch in visible if ch.get("name", "").casefold() == name]
        if len(matches) > 1:
            raise SetupError(f"Multiple channels named #{name}. Resolve duplicates first.")
        channel = url = None
        if matches:
            channel = check_channel(matches[0], spec, guild)
            hooks = api(f"/channels/{channel}/webhooks")
            if len(hooks) > 1:
                raise SetupError(f"Multiple webhooks in #{name}. Check Discord first.")
            if hooks:
                url = webhook_url(hooks[0], hook_name, channel, bot)
        items.append((key, spec, channel, hook_name, url))
    return items


def provision(api, guild, confirm=input):
    guild = snowflake(guild)
    info = api("/guilds/" + guild)
    me = api("/users/@me")
    if info.get("id") != guild or me.get("bot") is not True:
        raise SetupError("Expected a Discord bot and a matching server.")
    bot = snowflake(me["id"])
    print(f"Server {ascii(info['name'])} ({guild}), bot {ascii(me['username'])} ({bot})")
    print("New channels are private. Verify the audience of reused channels and check for hidden duplicates.")
    items = plan(api, guild, bot)
    for _, spec, channel, _, url in items:
        print(f"#{spec['name']}   " + (f"reuse {channel}" if channel else "create channel")
              + (" and reuse webhook" if url else " and create webhook"))
    if confirm("Type the server ID again to apply this plan, or press Return to cancel. ").strip() != guild:
        return None
    if items != plan(api, guild, bot):
        raise SetupError("Discord changed during confirmation. Review the new plan and retry.")

    values = []
    for key, spec, channel, hook_name, url in items:
        if not channel:
            channel = check_channel(api(f"/guilds/{guild}/channels", spec), spec, guild)
        if not url:
            hook = api(f"/channels/{channel}/webhooks", {"name": hook_name})
            url = webhook_url(hook, hook_name, channel, bot)
        values.append(f"DISCORD_{key}_WEBHOOK={url}")
    return values


def output_dir():
    home = Path.home().resolve(strict=True)
    repo = Path(__file__).resolve().parents[1]
    if repo == home or repo in home.parents or any((p / ".git").exists() for p in [home, *home.parents]):
        raise SetupError("The home directory must be outside any repository.")
    return home


def export(values):
    # mkstemp atomically creates a new private file, even on a rerun.
    fd, name = tempfile.mkstemp(dir=output_dir(), prefix="gear-xr-discord-", suffix=".env")
    with os.fdopen(fd, "w") as stream:
        os.fchmod(fd, 0o600)
        stream.write("\n".join(values) + "\n")
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("server_id", help="Discord server ID (digits only)")
    guild = snowflake(parser.parse_args().server_id)
    if os.name != "posix" or not sys.stdin.isatty():
        raise SetupError("Run in an interactive macOS or Linux terminal.")
    output_dir()
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        token = getpass.getpass("Discord bot token (hidden) ")
    values = provision(discord(token), guild)
    if values is None:
        print("Cancelled. Nothing changed.")
    else:
        print("Private Render env file saved at", export(values))
        print("Check channel access, import the file in Render, then delete the local copy.")


if __name__ == "__main__":
    try:
        main()
    except SetupError as exc:
        sys.exit(str(exc))
    except (Exception, KeyboardInterrupt):
        # No raw errors, response bodies, tokens, or request headers in logs.
        sys.exit("Setup stopped. Verify Discord access and rerun to resume.")
