# Connect the office to Discord

The office sends one-way messages through [Discord incoming webhooks](https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks). You can connect one channel now and add others later. The office works with all webhooks disabled.

## Choose channels

| Suggested channel | Render environment variable | Messages |
| --- | --- | --- |
| `#site-status` | `DISCORD_SITES_WEBHOOK` | Main and prototype availability changes, including recovery |
| `#code-updates` | `DISCORD_RELEASE_WEBHOOK` | New commits on `main`, with title, author, affected area and GitHub link |
| `#cell-id-checks` | `DISCORD_IDS_WEBHOOK` | Cell audit jobs, assigned computer and result summary |
| `#ml-validation` | `DISCORD_ML_WEBHOOK` | Benchmark jobs, assigned computer and result summary |
| `#office-arrivals` | `DISCORD_TEAM_WEBHOOK` | Display names of people and computers joining, including compute opt-in |

## Option A · Set up all five channels from a Mac or Linux computer

Choose this if a server administrator wants to use a Discord bot for setup. Option B avoids bot installation and works with existing channels.

1. In the [Discord developer portal](https://discord.com/developers/applications), create a dedicated application with a bot. Install it in the chosen server with **View Channels**, **Manage Channels** and **Manage Webhooks**. Leave Administrator and privileged intents disabled. Keep the bot token private.
2. In Discord, turn on **User Settings → Advanced → Developer Mode**. Right-click the server and choose **Copy Server ID**. Check the channel names above for conflicts, including hidden channels that the bot cannot see.
3. From the repository root, replace `SERVER_ID` with the numeric ID and run the command below.

```sh
python3 office/setup_discord.py SERVER_ID
```

4. Enter the bot token at the hidden prompt. Verify the server name, ID, bot and proposed actions. Type the same server ID again to confirm or press Return to cancel. The script sends no Discord messages.
5. Review the five channels. New channels deny `@everyone` visibility and explicitly allow the bot. Administrators can see them. Grant access to the intended team role in Discord and review existing permissions before enabling delivery.
6. The script saves only the five webhook variables in a new private `gear-xr-discord-*.env` file in your home directory. In the Render office service, import those variables under **Environment** or copy them individually, leaving all other settings intact. Save and deploy. Delete the local file afterward. Keep the bot token off Render.

Reruns reuse the same private channels and incoming webhooks when their names, topics and ownership match. If setup stops halfway through, review Discord and rerun with the same bot. The script refuses conflicting channels and webhooks and never deletes them. Avoid running two copies at once. See Discord’s [channel creation](https://docs.discord.com/developers/resources/guild#create-guild-channel) and [webhook permissions](https://docs.discord.com/developers/resources/webhook) for details.

## Option B · Set up manually

1. In the team's Discord server, create a private text channel or choose an existing one. Restrict it to teammates who should see those updates.
2. Open **Server Settings → Integrations → Webhooks** and create a webhook. Choose its channel and copy the webhook URL. Ask a server administrator if you lack permission to manage webhooks.
3. In Render, open the **office web service** and go to **Environment**. Add the corresponding variable above and paste the URL as its value. Use the standard `https://discord.com/api/webhooks/…` URL. Keep the URL private. Anyone with it can post to the channel.
4. Repeat for each channel, then save and deploy the environment changes. Leave unused variables unset. Keep URLs out of client code, screenshots, issues and the repository.
5. Review the configured variable names on the office service in Render. To confirm delivery, connect a device when the arrivals channel is enabled or start a routine audit when its channel is enabled. A failed delivery adds an activity entry. If the URL leaks, delete that webhook in Discord and replace the Render variable with a new URL.

## What the checks mean

- The monitor requests the two atlas homepages. It checks for the GEAR-XR page title and reuses HTTP cache validators to save bandwidth. A 304 means the previous valid page is unchanged. A timeout or blocked check is marked unknown. Opening a gene and verifying its cell assignments require the separate validation jobs.
- An initial healthy check is quiet. An initial failed or inconclusive check and later status changes trigger messages. Repeated identical states stay quiet.
- The monitor reads up to 12 recent [GitHub commits](https://github.com/venom1504/GEAR-XR/commits/main/) every three minutes at most. It infers scope from `dist/`, `protooype/dist/` and `office/` when the [GitHub API](https://docs.github.com/en/rest/commits/commits) provides that history. The author comes from GitHub or the Git author field. A commit alone cannot confirm deployment. The first successful check after startup loads history quietly. Subsequent changes are grouped into one message with up to four summaries and a history link for larger batches.
- Public GitHub access can hit rate limits. For a higher allowance, set `OFFICE_GITHUB_TOKEN` on the office service with read-only contents access to just this repository. On failure, the office keeps the previous history and reports that it might be stale.
- Notifications are best effort. Rate limits, outages, sleep and restarts can cause gaps. [Render free web services](https://render.com/docs/free) can spin down after inactivity. Checks only run while the service is awake. Restarting clears the in-memory comparison history. Use an independent uptime monitor if you need continuous coverage.

Webhooks do not read Discord messages or accept commands. Start and cancel jobs through the office. The local monitor tests use simulated responses and send no messages.

```sh
node --test office/monitor.test.mjs
python3 -B office/test_setup_discord.py
```

## Show the Mac monitors in the Office

The two Discord panels show the local monitor processes, the latest local state change and the time the Office heard from the host. State changes may include retries. The code monitor saves its state after each new GitHub or release revision. Neither panel reads Discord messages or guarantees delivery. Public visitors can see the two process flags and timestamps. The Office does not receive channel IDs, webhook URLs or Render credentials through this connection.

On the monitor host, run `node discord-report.mjs /path/to/gear-office --watch` from this directory. The host folder contains the existing `private/sync.pem` signing key and the monitors' `discord-status` directory. The companion checks the local .status and .updates-lock files and signs a status report every 30 seconds. It uses the existing Office public key with separate challenges for bot reports. The display goes stale after 100 seconds without a signed report. Closing the companion stops reporting and leaves both bots alone.
