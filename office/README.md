# GEAR-XR Second Brain

Open [Second Brain](https://gear-xr-office.onrender.com/) and choose **How to use** for a walkthrough or **About & credits** for the project's purpose, sharing details and credits. Choose **Let’s go** to see the GEAR-XR brain fracture and the orb pull in visible records one by one, picking up speed as the map fills in. Each strand grows toward an incoming record. A metallic click marks the moment the two meet. The intro uses the records and connections visible on your map. Replaying it creates no events. You can mute, pause or skip the intro.

The [direct map link](https://gear-xr-office.onrender.com/#brain) skips the intro. Drag to rotate and scroll or pinch to zoom. The lower-right controls pause the animation, toggle labels and reset the view. Select the GEAR-XR logo to return home.

Use **View** to switch between Network, [Life Tree](https://gear-xr-office.onrender.com/#tree), [CNN Layers](https://gear-xr-office.onrender.com/#cnn), Clusters, Grid and Brain without losing your place in the timeline. Life Tree groups records along luminous branches that meet at the Second Brain. Hover or select a record to reveal its other relationships. Scroll the names along the bottom to find individual bots.

**CNN Layers** organizes visible records into Atlas, Engineering, Models, Validation and Operations. Each dot opens one category. Hollow dots have no visible records. Use **Categories** to filter by area, type and text. A file bundle counts as one record. The faint curves between adjacent layers are schematic. White lines show recorded links for an inspected category. Only a new event or running job sends a gold pulse directly from the source to the Second Brain. The layout is inspired by neural networks and does not represent trained weights or predictions.

Drag to rotate, scroll or pinch to zoom, and hold Shift while dragging to pan. With the canvas focused, the arrow keys rotate the view, plus and minus zoom, and 0 recenters it. Pausing or scrubbing to a historical snapshot freezes the curves and hides signals. The view honors reduced motion preferences.

**Export features** creates a JSON file in your browser. Schema version 1 stores a numeric array indexed by UTC day, 32 fixed categories and three channels (record, pass and failure counts). It uses all layers at the selected timeline point, regardless of list filters. It covers up to 365 days ending on the newest visible day. The file reports omitted older or undated records. It contains no record text, names, paths or account IDs. Use care with team aggregates. Zeroes mean no matching observations. Snapshots reflect indexing dates, and multiple stages of a job can produce separate records. For a future time-series model, choose a prediction target and split by time before evaluating it. A category's position indicates no spatial relationship to its neighbors.

Hover a strand for its source and relationship. Click it or tap it to follow the connected records. **Search** also opens records by keyboard. Use the slider to stop at a point in project history and **Latest** to return. The map stays still between events. New activity briefly lights its links. Running Office checks keep moving while active. New AI connections use the visible paths for the welcome effect.

Each bot has a clickable name on the network and the Life Tree. Hover to trace a branch or select a name to see its history and choose **Inspect bot** for run controls. On small screens, scroll the names along the bottom. Life Tree also places the active or selected bot's name beside its branch. Sign in to the team view to see live ML runs. The **Site status** and **Code updates** monitors have separate controls. AI labels identify recorded authorization events and do not guarantee a currently active session.

While viewing the latest records, watch for a gold badge and a pulse along the new connections. Select the badge to open its record or dismiss it with ×. Events arriving together may share one notification. Initial history, timeline scrubbing and repeated heartbeats stay quiet. Team joins and worker activity are visible only to signed-in teammates. The motion control also pauses the badge animation.

A person gets a private team label when they join the Office in a browser or authorize an AI with their own named key. It stays in the history after they leave. A GitHub author or a worker alone never creates a person. The owner gives each key a short label. During ChatGPT or Claude authorization, the teammate enters their real name and GitHub username. A successful token exchange binds them to that key. Use the same details for additional AI connections. Hover over or focus the real name to trace matching commits and pushes. Click to inspect the activity. Matching recorded accounts and known Git author aliases link earlier credits to the same person. This does not verify GitHub account ownership. Unknown authors retain their recorded names. Follow a branch to its shared line into the Second Brain. The shared lines are visual routes, and only source records count toward the timeline total. A commit credits its author. A separate push event identifies the account that pushed the branch when GitHub provides one. Website file changes, deployments, site checks, bot process states and Discord message delivery are different events. A check definition describes what the bot can run. A completed benchmark shows what it recorded.

## History coverage

The initial archive spans the first static viewer, the mouse atlas and MERFISH work, expression grids, validation and projection tools, and the Office itself. The timeline uses repository timestamps, including reversions. A shared-file link means both changes touched that path. It implies no causal dependency. We retain up to six paths per commit and show up to two earlier related revisions. Search a gene, method, file, person or revision to narrow the view.

The public baseline includes published commits from main, gear-office and New.readme, available public pushes and GitHub Actions runs, and check definitions from their original catalog commit. Regenerate it from office/ with updated remote refs and saved public Actions and events responses using `python3 build_history.py runs.json events.json`. The Office polls for newer records while awake. GitHub retention and outages can leave gaps. Current probes replace earlier snapshots. Observed site transitions and Office jobs go to the shared journal. Team members see the titles and credits for shared notes and shared chat turns. Bodies stay in the journal. Restricted transcripts stay off the map.

The local owner can preview saved report counts with `node import-reports.mjs` from office/ in the original Office checkout. Use Node 24. Add `--deployments=path/to/records.json` for an optional JSON array of service, status, date and sha fields. Add `--send` to sign and import summaries for the team. Identical summaries are stored once. Repeat after new standalone local runs. No keys or raw measurements leave the Mac. A nonzero awaitingBackup count means the Mac sync still needs to acknowledge those rows.

## Shared project memory

Use [the journal and AI connection guide](JOURNAL.md) to choose a project-only invitation, grant separate access to restricted chat history, and connect a supported ChatGPT or Claude account. The journal is outside the public network. Bot activity and observed commits are recorded while the service is awake. Signed sync on the owner’s computer preserves the journal across restarts.

## Getting started

1. Choose **Connect AI**. Authorize ChatGPT or Claude with your individual team key. Return in the same browser to see the team view. To manage invitations, use Menu → Owner tools. The owner key is only stored for that tab. Use **Sign out of this browser** on shared devices.
2. After connecting, select your name to open **Team & compute**. The owner can copy separate invitations for team members and compute workers. Share each privately. Team members can see results and search the brain. Worker keys only let the worker volunteer for named jobs and report on its assignments. Use **Revoke** on an issued key to disconnect it and its linked AI tools. Access survives restarts when persistent storage is enabled.
3. On a participating computer, use an existing trusted GEAR-XR checkout containing this folder. For a new checkout, clone the office branch. The full atlas checkout is large. A sparse checkout is sufficient for the synthetic demo.

```sh
git clone --depth 1 --branch gear-office --filter=blob:none --sparse https://github.com/venom1504/GEAR-XR.git gear-office
cd gear-office
git sparse-checkout set office
python3 -B office/worker.py --check --allow ml-smoke
```

4. In **Menu → ML bots**, choose the KNN quick check. Copy its command, run it from the checkout on that computer, and paste the worker invitation when prompted. The owner can queue the test in the same panel. An eligible worker will pick up the job and report the result under **Recent runs**. Ctrl+C stops the worker. See the [worker guide](WORKER.md) for ML scripts and ID audit prerequisites.
5. Follow the [Discord guide](DISCORD.md) to enable individual feeds. Keep Discord and access secrets outside version control.

## Scope and limits

- Guests can browse public preset descriptions and GitHub changes. Connected devices, jobs and activity require team access. An owner alone can queue and cancel jobs. No remote shell or file browser is provided.
- A worker accepts only locally enabled presets. The server assigns eligible jobs oldest first, one per worker process. Several workers can run independent jobs. No shared GPU memory, network storage or distributed training is provided. A result is a trusted teammate's report. Consult the local output before using results for research.
- The GitHub panel labels saved history when the feed is unavailable. On a cold start, it can display the 12 public main commits through ed6968e from main-history.json. This file excludes emails and commit bodies. The first successful fetch establishes the live alert baseline. Saved history never triggers notifications or recommendations.
- The browser receives running check IDs through an authenticated stream and reconciles state every four seconds. If streaming is unavailable, polling alone can miss very short runs. GitHub is checked about every three minutes while the service is awake, subject to rate limits. Workers check in about every ten seconds. A stale device disappears after 45 seconds. A missing job heartbeat closes the job after 90 seconds. Check local logs before retrying. Pending jobs expire after 30 minutes.
- This is a single-instance preview. Live jobs and alert history live in memory. Only synced journal entries are backed up. Sleep or restart can interrupt checks and lose that state. After restart the journal waits for a fresh sync. Detailed job logs stay on the participating computer. Webhook messages, if enabled, can include display names and short run summaries.
- The two atlas websites remain independent. Current viewer changes must be merged deliberately into this branch to update checks on a fresh worker checkout.

## Operator notes

Use Node 22 or newer. From the repository root, start with `node office/server.mjs`. No npm dependencies are needed. Local preview binds to loopback on port 8787 by default. Render supplies PORT. Deploy a single web service from the gear-office branch at the repository root with automatic deployment off, a build check of `node --test office/*.test.mjs` and health path /healthz.

Set GEAR_ADMIN_HASH and GEAR_WORKER_HASH to distinct lowercase SHA-256 hex digests of independent, random 64-character hex keys. Hash the key text without a newline. Retain the originals securely off the server. Never use the permanent worker key for teammates. Rotate a lost key by replacing its digest in Render and redeploying. Revoke issued keys separately. Never place keys in URLs.

```sh
node --test office/*.test.mjs
python3 -B -m unittest discover -s office
```


## Persistent Office access

Use one active server per access repository. Configure `GEAR_ACCESS_REPO` with a separate private owner/repository, `GEAR_ACCESS_SSH` with its dedicated base64-encoded write deploy key and `GEAR_ACCESS_KEY` with a separate random 32-byte hex encryption key. Keep these in the service secret configuration. Set `GEAR_OWNER_NAME` for the owner’s attribution. The server requires Git and SSH, access to ssh.github.com on port 443 and an initialized main branch. With the access settings absent, grants are process-local. Incomplete settings or a failed restore block access.

The encrypted snapshot holds named invitation hashes, OAuth permissions, token hashes and rotation state. Each change waits for GitHub confirmation. Failed writes require retrying. Never force-push or roll back the branch because that could restore revoked access. The private journal uses independent keys and a separate backup. Consent tickets, browser presence, upload codes and live rooms remain temporary. Revoke access if a team key is shared accidentally.

For UCSC, stop the previous writer before starting a new one. Keep the same configuration and public origin for OAuth continuity. If the origin changes, authorize the AI tools again.

### Project files and automated tests

Open [Project files](https://gear-xr-office.onrender.com/#files) or [Automated tests](https://gear-xr-office.onrender.com/#tests). Filter by area, file name or outcome. Hover or focus a result to locate the point and click it to follow the source. Each file or data folder has a branch. Open a data folder to search its individual assets. The sidebar counts individual paths including local versions. A map label counts vertices. Folder contents are grouped so thousands of gene files do not cover the other labels.

The main tree refreshes on a new main commit. An incomplete GitHub response preserves the last complete index. Source dates describe the indexed snapshot. Local edits carry the file modification time. A test result describes its recorded run and retains that timestamp across restarts. Index loads never trigger job notifications. No browser action runs a test on a server or a teammate’s computer.

From the office directory, fetch and review origin/main and stage the intended Office source paths. Run `npm run map:refresh` before publishing to rebuild the source list and collect the main, prototype and Office suites. The viewer runner unpacks a temporary copy of the main test fixtures, requiring roughly 3 GB free. For an Office-only change use `node index-project.mjs` and `npm run checks:record`. Review and commit project-files.json, checks.json and viewer-checks.json with the release. The Office collector uses Node 22+ and Python 3. It discovers new cases and records only their identities, locations, outcomes and durations. Do not put secrets in test names.

For the optional team inventory, review local-project.json on the trusted machine. Each record has a project-relative path, title, area, modified flag and file modification time in milliseconds. Run `npm run checks:ml -- /path/to/GEAR-XR-repository` using the local research environment. Then run `node team-index.mjs /protected/path/to/journal.key` and stage only team-index.bin for this part. The encrypted file uses a separate derived key. Keep the plaintext, key and source outside Git. The server can still serve the public map without the key. Rebuild the encrypted inventory after key rotation or a local change.
