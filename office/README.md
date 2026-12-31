# GEAR-XR research office

This branch adds an independent web service for the mouse atlas. Use the station menu or select the 3D desks. Reset returns the camera to the overview. A browser without WebGL 2 still has the station menu.

Choose **Brain** to explore seven topics in the full window. **Browse** or Escape opens the search panel. **Office** goes back to the 3D floor. Drag to rotate and scroll to zoom. Click a label to open the topic or a bright record point to read its source. Animated lines and signals illustrate the groupings. They do not represent a trained neural network, inference or biological connectivity.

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

4. In **ML lab**, choose the KNN quick check. Copy its command, run it from the checkout on that computer, and paste the worker invitation when prompted. The owner queues the test from the same station. The job can start only on an eligible worker. Check the result on the desk or the overview. Ctrl+C stops the worker. See the [worker guide](WORKER.md) for ML scripts and ID audit prerequisites.
5. Follow the [Discord guide](DISCORD.md) to enable individual feeds. Keep Discord and access secrets outside version control.

## Scope and limits

- Guests can see the public office, preset descriptions, website checks and public commit information. Project search is public for indexed public documents and commits. Connected devices, jobs and activity require team access. An owner alone can queue and cancel jobs. No remote shell or file browser is provided.
- A worker accepts only locally enabled presets. The server assigns eligible jobs oldest first, one per worker process. Several workers can run independent jobs. No shared GPU memory, network storage or distributed training is provided. A result is a trusted teammate's report. Consult the local output before using results for research.
- The brain searches selected repository documents in the deployed office snapshot, [project decisions](DECISIONS.md), preset descriptions, recent commits on main and active-session results. Update reviewed decisions in Git and redeploy the office for durability. Keep sensitive notes out of this public repo. The brain uses text matching and simple rules to suggest a next check. It does not ingest private conversations, modify the viewer or decide whether a scientific result is valid.
- Browser polling runs every four seconds. Workers check in about every ten seconds. A stale device disappears after 45 seconds. A missing job heartbeat closes the job after 90 seconds. Check local logs before retrying. Pending jobs expire after 30 minutes.
- This is a single-instance preview. Temporary invitations, job state, event history and alert history live in memory. Sleep or restart can interrupt checks and lose that state. Documents are reindexed from the checkout on boot. Detailed job logs stay on the participating computer. Webhook messages, if enabled, can include display names and short run summaries.
- The two atlas websites remain independent. Current viewer changes must be merged deliberately into this branch to update the document snapshot and checks on a fresh worker checkout.

## Operator notes

Use Node 22 or newer. From the repository root, start with `node office/server.mjs`. No npm dependencies are needed. Local preview binds to loopback on port 8787 by default. Render supplies PORT. Deploy a single web service from the gear-office branch at the repository root with automatic deployment off, a build check of `node --test office/*.test.mjs` and health path /healthz. Use the repository's existing Three.js assets.

Set GEAR_ADMIN_HASH and GEAR_WORKER_HASH to distinct lowercase SHA-256 hex digests of independent, random 64-character hex keys. Hash the key text without a newline. Retain the originals securely off the server. Never use the permanent worker key for teammates. Rotate a lost key by replacing its digest in Render and redeploying. This clears temporary invitations. Never place keys in URLs.

```sh
node --test office/*.test.mjs
python3 -B -m unittest discover -s office
```
