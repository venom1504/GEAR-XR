# Connect a computer to GEAR Office

Opening the office in a browser gives you a seat. To contribute computation, run this optional worker from a trusted checkout on macOS or Linux (including WSL). No open ports or inbound access are needed.

## First check

1. Ask the office admin for the HTTPS address and a **worker** invitation. A team member login is a different key. Share invitations privately. With persistent storage enabled, issued keys continue to work until the owner revokes them.
2. Open a terminal at the root of GEAR-XR. Use Python 3.11 or newer. List the available checks and check a quick synthetic preset offline.

   ```sh
   python3 -B office/worker.py --list
   python3 -B office/worker.py --check --allow ml-smoke
   ```

3. Set the actual address, choose a display alias and run the worker. Paste your worker invitation at the hidden prompt. A launcher can instead supply `GEAR_WORKER_TOKEN` privately in the environment.

   ```sh
   OFFICE="https://YOUR-OFFICE.onrender.com"
   python3 -B office/worker.py --url "$OFFICE" --name "Lab laptop" --allow ml-smoke
   ```

4. The admin can queue **KNN quick check** in **Menu → ML bots**. The worker polls every 10 seconds. It verifies a tiny synthetic holdout with known errors. Passing confirms the handoff and calculation, with no claim about real mouse predictions.
5. Stop with Ctrl+C. Run without `--allow` for presence only. To take a maximum of one job, queue it first, then use `--once`. Without that flag an authorized operator can request the listed checks repeatedly while the worker is connected.

## Add checks deliberately

Run `python3 -B office/worker.py --check` for a local inventory. This checks for scripts, packages and source files. It cannot guarantee installed package compatibility, browser availability or sufficient memory. If any explicitly requested preset lacks a prerequisite, startup fails before contacting the office. Restart with a comma-separated subset.

- **Public checkout**. With Node.js 22+ and full viewer assets, add `ids-test,ids-projection` to verify cell and expression payloads, projection math and input rules. The first check reads hundreds of MB locally.
- **Source audits**. Place the original ABCA-2 `cells.csv` and `coords.csv` in `../output/abc-check/`. For ABCA-1 place those specimen-specific files plus `Zhuang-ABCA-1-log2.h5ad` in `../output/abc1/`. Use `ids-local-1,ids-local-2,ids-coordinates`. ABCA-1 needs NumPy, pandas and h5py. Source files are checked against the project manifests.
- **Browser checks**. Install Google Chrome and run `npm install --no-save --package-lock=false playwright` in the repo or set `GEAR_PLAYWRIGHT` to an absolute Playwright package directory. `ids-picking` tests the local viewer. `ids-live-main` and `ids-live-prototype` check ABCA-2 with the cached CSVs, and `ids-live-1` samples ABCA-1 search and grid interactions. Only select presets marked **[web]** if the deployed asset downloads and site bandwidth are acceptable.
- **Research scripts**. Advanced ML requires the project’s existing research checkout including `scripts/benchmark_mouse.py`, `scripts/mouse_*.py`, and corresponding tests. These may be absent from a public clone. Use the team's approved copies and local source data. The worker does not fetch missing research code or matrices. Install NumPy, SciPy and h5py in a virtual environment, plus pandas for the ABCA-1 source audit and XGBoost for trees. Run the worker with that environment’s Python.
- **ML scope**. `ml-test` and `ml-panel-test` run synthetic regression tests. `ml-block-1,ml-block-2` evaluate the packaged targets. The target-excluded, transfer, graph, two-stage and full-panel runs require the corresponding H5AD files. The second matrix belongs at `../output/abc-storage/source/Zhuang-ABCA-2-log2.h5ad`. For `ml-trees`, first run `ml-knn` on that same computer. It uses the latest completed two-specimen KNN split. These can take hours, use substantial RAM and produce large local files. See `MOUSE_BENCHMARK.md` in the research checkout for interpretation and report generation.

Example on an existing project workstation with the benchmark environment already installed, from the repository root

```sh
PY=../output/abc-storage/env/bin/python
# Only for workstations with a separate tree dependency folder
export PYTHONPATH="$PWD/../output/abc-storage/tree-deps${PYTHONPATH:+:$PYTHONPATH}"
"$PY" -B office/worker.py --check --allow ml-test,ml-block-2,ids-local-2
"$PY" -B office/worker.py --url "$OFFICE" --name "Lab workstation" --allow ml-test,ml-block-2,ids-local-2
```

## Limits and visibility

Each worker accepts one local preset at a time, with a 24-hour limit per run. Multiple workers can process independent jobs. They do not combine memory, share GPU sessions or split a single job. Do not start overlapping workers against the same checkout. Closing a browser tab leaves the terminal worker running. Cancelling from the office takes effect at the next heartbeat. A worker rides out brief gaps: a running job keeps going while Office is unreachable for up to 75 seconds, a finished result is resent for the same period, and an idle worker waits up to 30 minutes for Office to return. A longer silence, a refused key or a lost job assignment stops the running process. Closing the terminal stops the job, the same as Ctrl+C. Each run folder keeps a `result.json` beside its log. Reconnect manually after a failure.

The worker posts its alias, random session ID, allowed checks, compute status and, when enabled, logical CPU count and available total machine memory information. The server receives only completion status, elapsed time and selected aggregate counts. Team members and configured Discord channels may see job summaries and your alias. Cell data, source files, logs, paths and model artifacts stay on your machine. Inspect logs under `../output/office-runs/` and benchmark artifacts under `../output/mouse-benchmarks/`. A passed ML run indicates successful execution, not an accuracy threshold or approval to change measurements.

### Team checks

Add `--team` alongside your chosen `--allow` list to accept checks from other connected members. To share every preset that passes local preflight, run the following from the gear-office checkout. This can use significant CPU, disk and network bandwidth.

```sh
python3 office/worker.py --url https://gear-xr-office.onrender.com --name "My computer" --team --all-available
```

Use a unique worker invitation. Members select a check and choose an available computer. A team request expires after 45 seconds without pickup and cannot transfer to another machine. Stop the worker with Ctrl+C. No remote desktop, file browsing or arbitrary commands are exposed.
