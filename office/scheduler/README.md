# Running the Office bots while Render sleeps

The Cloudflare Worker checks both atlas sites and Discord activity every minute.
It checks GitHub's public commit feeds for both website directories on the
main branch on that same schedule. If an author name is missing on a
new commit, it attempts a public API lookup using the matching revision.
GitHub changes are labeled as unconfirmed until a separate source verifies deployment.
A confirmed outage requires two consecutive failures. Only the initial outage alert
requests an everyone mention. An inconclusive probe doesn't rearm that alert.

Cloudflare checks channel and public thread metadata for the four configured channels.
It checks the most recent 100 archived public threads per channel hourly. It calls the
Office on the first run and when those activity fingerprints change. The Office reads
the Discord messages, merges by stable Discord message ID and writes the encrypted
journal. A failed wake leaves the previous fingerprints in place for another attempt.
The Office also scans while awake. If Render runs out of hours, the independent
alerts can still run, but archiving must wait for the Office to be reachable.

## Installation

1. Run the Office tests from the office directory with Node 24 using
   `node --test *.test.mjs`. The scheduler tests use local fixtures.
2. From this directory, sign in with Wrangler on the free account. Create the
   database once with `wrangler d1 create gear-xr-bots`. Copy
   `wrangler.example.toml` to the ignored `wrangler.toml` and fill in its database ID.
3. Run `wrangler d1 execute gear-xr-bots --remote --file=schema.sql --yes`
   then `wrangler deploy`. The table starts disabled. Reapplying the schema
   preserves existing state and never changes the activation flag.
4. Set the Worker secrets privately with Wrangler. Use only
   `DISCORD_JOURNAL_TOKEN`, `DISCORD_SITES_WEBHOOK`, `DISCORD_RELEASE_WEBHOOK`
   and `SYNC_KEY` (a fresh 32-byte random value encoded as lowercase hex).
   Never send the complete Render configuration to Cloudflare. Keep journal,
   access, GitHub and Render credentials on the Office.
5. Wait for the disabled Worker to report all three checks healthy. It tests
   the two Discord destinations without posting. Inspect the authenticated
   `GET /status` with the sync key as a bearer token using a private client.
   It exposes only health and timestamps. During setup the same authenticated
   client can send `POST /preflight` to check the external connections without
   posting, waking Render or changing the saved state. This route is disabled
   once active. Cron changes can take 15 minutes.
6. Retain `GEAR_BOT_CONFIG` in Render. Set `GEAR_SCHEDULER` to JSON with
   `origin` (the exact HTTPS workers.dev origin with no trailing slash)
   and `key` (the same sync key). Deploy the Office. Confirm Render still
   owns the alerts and unauthenticated requests to `POST /api/discord/catchup`
   return 403.
7. Enable the Worker with the command below. Confirm a fresh `lastSync`,
   healthy reports and the Cloudflare host in the Office. Keep the Mac senders off.

```sh
wrangler d1 execute gear-xr-bots --remote --command="UPDATE scheduler SET enabled=1 WHERE id=1 AND lease_until=0"
```

Check that one row changed. If a check held the lease, retry after it completes.
For rollback, set enabled to 0 with the same lease guard and wait for the
Office to report Render again. If Cloudflare is unavailable, stop the trigger
and let any in-flight jobs finish before removing the Render setting. The
Office pauses outgoing alerts if it cannot determine who owns them.

D1 keeps status counters, last commit IDs, timestamps, activity digests and
a short lease in one row. It never stores message text or tokens. There are
1,440 scheduled runs per day and normally two database writes per run.
Checks can be delayed by outages or rate limits. A lost Discord delivery
acknowledgment can cause a retry. Journal deduplication is per message ID.
