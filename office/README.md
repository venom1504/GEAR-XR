# GEAR-XR Second Brain

Open [the project network](https://gear-xr-office.onrender.com/) to explore the mouse atlas project. Both `/` and `/#brain` open the same full-window network. Drag to rotate and scroll or pinch to zoom. The lower-right controls pause the animation, toggle labels and reset the view.

Select a topic label to see its records or a bright point to read an individual source. Use **Search** to find a record by keyword. Open **Menu** for activity, website uptime, GitHub changes, ML lab, cell ID checks, team and Discord settings. Press Escape to return to the map. The animated signals illustrate how project information is grouped. ML and cell ID topics show a running count and faster pulses during a check. The team topic shows how many connections are online. They do not measure neural activity or model inference.

## Getting started

1. Choose **Connect** with your display name and an owner or team key. A tab keeps the key in session storage until you disconnect or close it. Use a trusted device. Names are self-reported. Use distinct labels for people and workers.
2. In **Team**, the owner can copy separate invitations for team members and compute workers. Share each privately. Team members can see results and search the brain. Worker keys only let the worker volunteer for named jobs and report on its assignments. Temporary keys expire after 24 hours or on restart. Revoke temporary keys invalidates all of them.
3. On a participating computer, use an existing trusted GEAR-XR checkout containing this folder. For a new checkout, clone the office branch. The full atlas checkout is large. A sparse checkout is sufficient for the synthetic demo.

```sh
git clone --depth 1 --branch gear-office --filter=blob:none --sparse https://github.com/venom1504/GEAR-XR.git gear-office
cd gear-office
git sparse-checkout set office
python3 -B office/worker.py --check --allow ml-smoke
```

4. In **ML lab**, choose the KNN quick check. Copy its command, run it from the checkout on that computer, and paste the worker invitation when prompted. The owner can queue the test in the same panel. An eligible worker will pick up the job and report the result under **Recent runs**. Ctrl+C stops the worker. See the [worker guide](WORKER.md) for ML scripts and ID audit prerequisites.
5. Follow the [Discord guide](DISCORD.md) to enable individual feeds. Keep Discord and access secrets outside version control.

## Scope and limits

- Guests can see the public office, preset descriptions, website checks and public commit information. Project search is public for indexed public documents and commits. Connected devices, jobs and activity require team access. An owner alone can queue and cancel jobs. No remote shell or file browser is provided.
- A worker accepts only locally enabled presets. The server assigns eligible jobs oldest first, one per worker process. Several workers can run independent jobs. No shared GPU memory, network storage or distributed training is provided. A result is a trusted teammate's report. Consult the local output before using results for research.
- The brain searches selected repository documents in the deployed office snapshot, [project decisions](DECISIONS.md), preset descriptions, recent commits on main and active-session results. Update reviewed decisions in Git and redeploy the office for durability. Keep sensitive notes out of this public repo. The brain uses text matching and simple rules to suggest a next check. It does not ingest private conversations, modify the viewer or decide whether a scientific result is valid.
- The GitHub panel labels saved history when the feed is unavailable. On a cold start, it can display the 12 public main commits through ed6968e from main-history.json. This file excludes emails and commit bodies. The first successful fetch establishes the live alert baseline. Saved history never triggers notifications or recommendations.
- Browser polling runs every four seconds. Workers check in about every ten seconds. A stale device disappears after 45 seconds. A missing job heartbeat closes the job after 90 seconds. Check local logs before retrying. Pending jobs expire after 30 minutes.
- This is a single-instance preview. Temporary invitations, job state, event history and alert history live in memory. Sleep or restart can interrupt checks and lose that state. Documents are reindexed from the checkout on boot. Detailed job logs stay on the participating computer. Webhook messages, if enabled, can include display names and short run summaries.
- The two atlas websites remain independent. Current viewer changes must be merged deliberately into this branch to update the document snapshot and checks on a fresh worker checkout.

## Operator notes

Use Node 22 or newer. From the repository root, start with `node office/server.mjs`. No npm dependencies are needed. Local preview binds to loopback on port 8787 by default. Render supplies PORT. Deploy a single web service from the gear-office branch at the repository root with automatic deployment off, a build check of `node --test office/*.test.mjs` and health path /healthz.

Set GEAR_ADMIN_HASH and GEAR_WORKER_HASH to distinct lowercase SHA-256 hex digests of independent, random 64-character hex keys. Hash the key text without a newline. Retain the originals securely off the server. Never use the permanent worker key for teammates. Rotate a lost key by replacing its digest in Render and redeploying. This clears temporary invitations. Never place keys in URLs.

```sh
node --test office/*.test.mjs
python3 -B -m unittest discover -s office
```
