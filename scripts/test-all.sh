#!/bin/bash
# test-all.sh — BeanPool automated check runner with concurrency capping & scope auto-detection.
#
# GitHub is the merge gate (Marty, 1 Nov 2026; docs/merge-gate.md): .github/workflows/ci.yml runs this script's checks,
# split across shards, on a PR and on its merge queue entry. On a Mac, for a lane or scripts/merge-queue/tripwire.sh, it
# decides no merge. `bash scripts/test-all.sh --all` runs every check with no diff-scoping, and a run that passes every
# check on a clean, committed tree appends a record to <git common dir>/test-all-green that
# scripts/test-all-merge-check.sh reads. scripts/test-all-pr.sh runs it on a PR merged with current main.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1
# failing_tests_summary, which names the failing tests in the report below, and the green record. Kept in its own
# file so scripts/test-failing-tests-summary.sh can run the first against captured output without running this script.
# shellcheck source=test-all-lib.sh
. "$SCRIPT_DIR/test-all-lib.sh"

FAST=0
FORCE_ALL=0
ALL_REQUESTED=0   # --all itself; FORCE_ALL is also set when there is no base to diff against
BYPASS=0

for arg in "$@"; do
  if [ "$arg" = "--fast" ] || [ "$arg" = "--quick" ]; then
    FAST=1
  elif [ "$arg" = "--all" ]; then
    FORCE_ALL=1
    ALL_REQUESTED=1
  elif [ "$arg" = "--bypass-review" ]; then
    BYPASS=1
  fi
done

# No check sees a real admin password or Cloudflare credential from this shell (test-all-lib.sh says why).
scrub_test_env

# --all is the merge gate's run, and it records green, so it runs every server suite. SERVER_SUITES_ONLY (a
# run-server-suites.mjs knob for reproducing one suite) would narrow it to those and still record a full green, so --all
# drops it rather than refusing to record: the run then is what its name and its record say. Run without --all to narrow.
if [ $ALL_REQUESTED -eq 1 ] && [ -n "${SERVER_SUITES_ONLY:-}" ]; then
  echo "ℹ️  --all runs every server suite: ignoring SERVER_SUITES_ONLY=$SERVER_SUITES_ONLY (leave out --all to run only those)."
fi
[ $ALL_REQUESTED -eq 1 ] && unset SERVER_SUITES_ONLY

# CI's shards (.github/workflows/ci.yml) each run a part of this: TEST_ALL_ONLY="name name" runs only the checks named
# (each must be a check below), SERVER_SUITES_SHARD=i/K only the i-th of K parts of the server suites, and
# TEST_ALL_TEST_SLICE adds turbo arguments to the `test` check (`--only --filter=beanpool-pillar -- --shard=1/2`). A run
# narrowed by TEST_ALL_ONLY never records green. Without it, --all is the merge gate's full run as before: it drops the
# other two, as it drops SERVER_SUITES_ONLY. Not passed on to the checks (merge_gate runs this script again inside).
TEST_ALL_ONLY=$(echo ${TEST_ALL_ONLY:-})
TEST_ALL_TEST_SLICE="${TEST_ALL_TEST_SLICE:-}"
export -n TEST_ALL_ONLY TEST_ALL_TEST_SLICE
if [ $ALL_REQUESTED -eq 1 ] && [ -z "$TEST_ALL_ONLY" ]; then
  for knob in SERVER_SUITES_SHARD TEST_ALL_TEST_SLICE; do
    [ -n "${!knob:-}" ] && echo "ℹ️  --all runs every check in full: ignoring $knob=${!knob} (TEST_ALL_ONLY narrows a run, and it then records no green)."
    unset "$knob"
  done
fi
if [ -n "$TEST_ALL_ONLY" ]; then
  ALL_CHECKS=" $(sed -nE 's/^ *(run|skip)_check "([a-z0-9_]+)".*/\2/p' "$SCRIPT_DIR/test-all.sh" | sort -u | tr '\n' ' ')"
  for name in $TEST_ALL_ONLY; do
    case "$ALL_CHECKS" in
      *" $name "*) ;;
      *) echo "❌ TEST_ALL_ONLY names $name, which is no check here. The checks:$ALL_CHECKS"; exit 2 ;;
    esac
  done
  echo "🎯 TEST_ALL_ONLY: running only $TEST_ALL_ONLY${TEST_ALL_TEST_SLICE:+ (test: $TEST_ALL_TEST_SLICE)}${SERVER_SUITES_SHARD:+ (server suites shard $SERVER_SUITES_SHARD)}. This run records no green."
fi
# True when the check is in this run: every check, or only those TEST_ALL_ONLY names.
selected() { [ -z "$TEST_ALL_ONLY" ] || [[ " $TEST_ALL_ONLY " == *" $1 "* ]]; }

# Stop before anything else if the install is older than a package.json. A missing dependency surfaces as "Cannot
# find module ..." from tsc, vitest and the server suites, which reads like broken code; this names the real problem.
node scripts/check-deps-installed.mjs || exit 1

# Build shared packages (@beanpool/core, @beanpool/engine, @beanpool/signin) before parallel checks fan out.
# Their dist is shared across packages (pwa, server, native, engine). Building them once here prevents
# concurrent tsc executions from racing on dist when build and test run side by side.
if [ -d "packages/beanpool-core" ]; then
  pnpm turbo run build --filter=@beanpool/core --filter=@beanpool/engine --filter=@beanpool/signin
fi

# The commit under test, and whether the tree is exactly that commit, for the green record at the end.
[ $ALL_REQUESTED -eq 1 ] && [ -z "$TEST_ALL_ONLY" ] && green_run_start

# Scope auto-detection via git diff (unless FORCE_ALL=1)
HAS_CORE_CHANGES=1
HAS_ENGINE_CHANGES=1
HAS_SERVER_CHANGES=1
HAS_NATIVE_CHANGES=1

if [ $FORCE_ALL -eq 0 ] && [ $FAST -eq 0 ]; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    BASE_REF="origin/main"
    if ! git rev-parse --verify "$BASE_REF" >/dev/null 2>&1; then
      if git rev-parse --verify HEAD~1 >/dev/null 2>&1; then
        BASE_REF="HEAD~1"
      else
        FORCE_ALL=1
      fi
    fi
    CHANGED_FILES=$(git diff --name-only "$BASE_REF"... 2>/dev/null; git status --porcelain 2>/dev/null | awk '{print $2}')
    
    if [ -n "$CHANGED_FILES" ]; then
      # Here-strings, not echo | grep -q: under pipefail a match can end grep before echo has written everything, and the
      # SIGPIPE would read as "no change here" and skip that package's suites.
      grep -q "^packages/beanpool-core/" <<<"$CHANGED_FILES" || HAS_CORE_CHANGES=0
      grep -q "^packages/beanpool-engine/" <<<"$CHANGED_FILES" || HAS_ENGINE_CHANGES=0
      # The sign-in checks in packages/beanpool-signin are the server's: its sso and keeper suites cover them. So is a
      # change to the list of server suites or the runner that runs them.
      grep -q -E "^(apps/server|packages/beanpool-signin)/|^scripts/(run-)?server-suites\.mjs$" <<<"$CHANGED_FILES" || HAS_SERVER_CHANGES=0
      grep -q "^apps/native/" <<<"$CHANGED_FILES" || HAS_NATIVE_CHANGES=0
    fi
  fi
fi

if [ $FAST -eq 1 ]; then
  HAS_CORE_CHANGES=0
  HAS_ENGINE_CHANGES=0
  HAS_SERVER_CHANGES=0
  HAS_NATIVE_CHANGES=0
  echo "⚡ FAST MODE: Skipping package-specific sub-checks."
fi

# Keep every log of a failing or stopped run. CI sets TEST_ALL_LOG_DIR and uploads that directory as a
# workflow artifact; run locally, the temp dir is simply left in place. Passing runs keep nothing.
keep_logs() {
  if [ -n "${TEST_ALL_LOG_DIR:-}" ] && mkdir -p "$TEST_ALL_LOG_DIR" && cp "$LOGDIR"/*.log "$TEST_ALL_LOG_DIR"/; then
    echo "Full logs of every check copied to $TEST_ALL_LOG_DIR"
  else
    trap - EXIT INT TERM
    echo "Full logs of every check kept in $LOGDIR"
    LOGDIR=""
  fi
}

# A run stopped part-way: Ctrl-C, or CI's `timeout -s INT 115m` (.github/workflows/ci.yml), which signals every check
# too. The trap used to delete $LOGDIR then, so a hang on CI uploaded nothing and never said which check hung (#2134).
# This names the checks that had not finished, starts none that wait on build, gives the rest up to 30 s to end (turbo
# under GitHub Actions holds a task's output until the task ends: measured 1-2 s after the signal), and keeps the logs.
stop_run() {
  local rc="$1" name unfinished="" waited=0
  trap '' INT TERM
  touch "$LOGDIR/stopped"
  for name in "${NAMES[@]}"; do [ -f "$LOGDIR/$name.rc" ] || unfinished="$unfinished $name"; done
  echo ""
  echo "⏹  Run stopped. Checks unfinished:${unfinished:- none}"
  while [ -n "$(jobs -rp)" ] && [ $waited -lt 30 ]; do sleep 1; waited=$((waited + 1)); done
  for name in $unfinished; do
    echo ""
    echo "━━━ $name (last 40 lines) ━━━"
    tail -40 "$LOGDIR/$name.log"
  done
  echo ""
  keep_logs
  [ -n "$LOGDIR" ] && rm -rf "$LOGDIR"
  exit "$rc"
}

# The checks that start once build has finished wait here (each says why). A stopped run starts none of them: build
# ends BECAUSE of the stop, and a check launched then would outlive the run. A run without the build check (a CI shard)
# has nothing to wait for: core, engine and signin, the dist the waiting checks read, were built above.
wait_for_build() {
  selected build || return 0
  until [ -f "$LOGDIR/build.rc" ] || [ -f "$LOGDIR/stopped" ]; do sleep 1; done
  if [ -f "$LOGDIR/stopped" ]; then echo "Not started: the run was stopped."; return 1; fi
}

LOGDIR=$(mktemp -d)
trap 'rm -rf "$LOGDIR"' EXIT
trap 'stop_run 130' INT
trap 'stop_run 143' TERM
PIDS=()
NAMES=()
SKIPPED_NAMES=()

RUN_START=$(date +%s)

MAX_CONCURRENT_JOBS=4

run_check() {
  local name="$1"
  shift
  selected "$name" || return 0

  while [ $(jobs -rp | wc -l) -ge $MAX_CONCURRENT_JOBS ]; do
    sleep 0.2
  done

  # Each check times ITSELF, in a subshell, and writes "<start offset> <duration>" to $name.dur.
  # The collection loop below reaps in launch order, so timing there would credit a check that
  # finished early with all the time it then sat waiting to be reaped — which is precisely the
  # number you must not get wrong when the question is what is overlapping with what.
  # $name.rc, written last, is how another check waits for this one (the server suites wait for build).
  (
    CHECK_START=$(date +%s)
    "$@" > "$LOGDIR/$name.log" 2>&1
    CHECK_RC=$?
    CHECK_END=$(date +%s)
    echo "$((CHECK_START - RUN_START)) $((CHECK_END - CHECK_START))" > "$LOGDIR/$name.dur"
    echo "$CHECK_RC" > "$LOGDIR/$name.rc"
    exit $CHECK_RC
  ) &
  PIDS+=($!)
  NAMES+=("$name")
}

# "185" -> "3m05s"; "47" -> "47s". Durations only, so no hour case.
fmt_secs() {
  if [ "$1" -ge 60 ]; then
    printf '%dm%02ds' $(($1 / 60)) $(($1 % 60))
  else
    printf '%ds' "$1"
  fi
}

skip_check() {
  local name="$1"
  selected "$name" || return 0
  SKIPPED_NAMES+=("$name")
}

# A check that needs another to finish first waits here; a run without that other check (a CI shard) does not wait.
# On CI, browser shards already install Chromium in an earlier step, so the browser checks don't need to wait for contrast.
wait_for_check() {
  [ -z "${CI:-}" ] || return 0
  selected "$1" || return 0
  while [ ! -f "$LOGDIR/$1.rc" ]; do sleep 1; done
}

# Turbo fan-out caps, CI only.
#
# A public-repo `ubuntu-latest` runner has FOUR vCPUs. The four turbo checks below all start at
# +0s, each is its own `pnpm turbo run` fanning out across the workspace at turbo's default
# concurrency of 10, and five of the eight `test` tasks are vitest, which sizes its worker pool
# from the machine's cores. That is comfortably thirty-odd processes competing for four cores, and
# it is why five PRs failed in one night on timing-sensitive tests that passed on re-run: the
# manager polling tests, a pwa chat test, the registrar clock-skew check — all inside `test`, all
# running in that window.
#
# Measured on this PR (#1073), the run is 14m41s and its critical path is:
#     build 2m40s (+0s)  ->  federation 12m01s (+2m40s)  ->  end
# (federation is the server_suites check now, run several at a time; it still starts after build.)
# federation waits on build and then IS the rest of the run, so `build` is deliberately NOT
# capped: every second build spends sharing the runner is a second on the whole job.
#
# lint (1m52s), test (3m48s) and typecheck (2m32s) all finish ~11 minutes before the run does.
# That slack is the budget being spent here — they are capped, they get slower, and the job does
# not, while the timing-sensitive suites inside `test` stop being run four-abreast.
#
# Local runs are untouched. A developer machine has the cores, and a cap there would only make
# `pnpm test-all` slower for no one benefit.
# The native vitest suite reads this (apps/native/vitest.config.ts) as its test and hook timeout: the
# 5 s default fails on a busy shared Mac. Passed through turbo by turbo.json. Generous, not tight: a
# real hang still fails, just at 30 s.
export TEST_ALL_TIMEOUT_MS="${TEST_ALL_TIMEOUT_MS:-30000}"

if [ -n "${CI:-}" ]; then
  TURBO_TEST_ARGS="--concurrency=2"   # at most 2 vitest processes at a time
  TURBO_AUX_ARGS="--concurrency=1"    # lint and typecheck have the most slack of all
else
  TURBO_TEST_ARGS=""
  TURBO_AUX_ARGS=""
fi

echo "🚀 Running BeanPool checks (max $MAX_CONCURRENT_JOBS parallel jobs)..."
if [ -n "${CI:-}" ]; then
  echo "   CI: turbo capped — test $TURBO_TEST_ARGS, lint/typecheck $TURBO_AUX_ARGS, build uncapped (critical path)"
fi
echo ""

# Server suites. Every apps/server/src/test-*.ts run listed in scripts/server-suites.mjs. These are script-style checks,
# not vitest, so `turbo run test` does not see them; scripts/run-server-suites.mjs runs them several at a time, each in
# its own process with its own data dir and temp dir and a 300 s limit, longest first, then a short serial tail. The
# invariants they pin (beans never minted unbacked, a peer's reach bounded by its cap, one member never reading
# another's messages) are exactly the kind that must not depend on someone remembering to run them.
#
# Triggered by SERVER, CORE or ENGINE changes. The suites exercise @beanpool/core's ledger and fee behaviour and the
# engine the server imports, so a change there could otherwise break settlement conservation with nothing running them.
#
# They start once `build` has FINISHED, not beside it: `tsx` resolves @beanpool/core to its dist, and `turbo run build`
# rewrites that dist, so running both at once gives non-deterministic module resolution. The check is launched right
# after build and waits for build's .rc, so it starts the moment build is done rather than queueing for a free slot
# behind the checks launched after it. A failed build is reported by its own check; the suites still run.
run_server_suites() {
  wait_for_build || return 1
  ! selected build || [ "$(cat "$LOGDIR/build.rc")" = "0" ] || echo "⚠️  build failed; these suites ran against whatever dist it left."
  SERVER_SUITES_SUMMARY="$LOGDIR/server_suites.summary" node scripts/run-server-suites.mjs
}

# Core Monorepo Checks. The *_ARGS expansions are deliberately unquoted: empty off-CI, they must
# disappear rather than become an empty argument that turbo would reject. Launch order is start order under the
# slot cap: the long ones (build, then the server suites behind it, test, settings_phone_width) go first.
run_check "build"         pnpm turbo run build
if [ $HAS_SERVER_CHANGES -eq 1 ] || [ $HAS_CORE_CHANGES -eq 1 ] || [ $HAS_ENGINE_CHANGES -eq 1 ]; then
  run_check "server_suites" run_server_suites
else
  skip_check "server_suites"
fi
run_check "test"          pnpm turbo run test --continue $TURBO_TEST_ARGS $TEST_ALL_TEST_SLICE

# Node Settings on a phone. Owners open /settings from the app Manage button, in the phone browser, so every
# screen has to work at 320px wide with large text. apps/manager/e2e/phone-width.mjs builds Settings into a temp
# folder, answers the node API from fixtures (no node is contacted), and fails if any screen, the menu, the manual,
# a modal or the app sign-in hand-off scrolls the page sideways, or a modal cannot be reached with the keyboard up.
run_check "settings_phone_width" bash -c 'pnpm --filter @beanpool/manager exec playwright install --only-shell chromium && pnpm --filter @beanpool/manager test:phone-width'

# Connected assistants (admin MCP S3) on a phone: Access & Security cards at 320px wide, normal and 1.3x text, light and dark.
run_check "settings_phone_assistants" bash -c 'pnpm --filter @beanpool/manager exec playwright install --only-shell chromium && pnpm --filter @beanpool/manager test:connected-assistants'

# Assistant suggestions (admin MCP S4) on a phone: Triage & Moderation cards at 320px wide, normal and 1.3x text, light and dark.
run_check "settings_phone_suggestions" bash -c 'pnpm --filter @beanpool/manager exec playwright install --only-shell chromium && pnpm --filter @beanpool/manager test:agent-suggestions'

# Fresh-proof (owner-delete S4a): an owner fresh-proof box is on screen at the press, survives a second Manage press, never offers spent code.
run_check "settings_phone_fresh_proof" bash -c 'pnpm --filter @beanpool/manager exec playwright install --only-shell chromium && pnpm --filter @beanpool/manager test:fresh-proof'

# In-page question (owner-delete S4b item 6): top element and answerable from page or inside modal, at 1280px and 320px.
run_check "settings_phone_in_page_confirm" bash -c 'pnpm --filter @beanpool/manager exec playwright install --only-shell chromium && pnpm --filter @beanpool/manager test:in-page-confirm'

# The web app in dark mode, every class string at once (PR #1833: five review rounds each found a new shape of the same
# fault). apps/pwa/e2e/dark-class-check.mjs builds src/index.css with the app's vite config (the shipped rules, byte for
# byte, and no other package needs building), draws every class string in apps/pwa/src in headless Chromium in dark mode,
# each inside its JSX parents, and fails if its words read under 4.5:1 (3:1 large) at rest, under the pointer or with
# keyboard focus. Canaries of each known shape must fail first, so a check gone blind fails too. No node; about 30 s.
run_check "pwa_dark_classes" bash -c 'pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium && pnpm --filter @beanpool/pwa dark-class-check'

# Wide-screen responsive layout checks in headless Chromium (PR #2440).
# apps/pwa/e2e/wide-pages-check.mjs renders pages via Vite and Chromium, verifying card widths
# and tool photo constraints across desktop viewports. No node; about 10 s.
run_check "pwa_wide_pages" bash -c 'pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium && pnpm --filter @beanpool/pwa wide-pages-check'

# The group-history screens on a phone (the group-history-after-rekey design, section 7): apps/native/e2e/locked-history-320.mjs
# renders the real components through react-native-web in Chromium at 320 wide with 1.3x text, light and dark, and fails on
# a sideways scroll, cut text, a button under 48dp or text under 4.5:1. Same browser as above, from the PWA's Playwright.
# It bundles @beanpool/core from its dist, so like the server suites it starts once build has finished.
run_native_phone_width() {
  wait_for_build || return 1
  pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium && node apps/native/e2e/locked-history-320.mjs
}
run_check "native_phone_width" run_native_phone_width

# The phone's buttons and labels in light AND dark, read from the source (Save Profile was white on white in dark for two
# weeks after the colour library moved: settings.tsx set text.heading under text.inverse, the same #ffffff in darkColors).
# apps/native/utils/button-contrast.ts parses app/, components/ and tools/ with the TypeScript compiler, finds each piece of words
# with the background its own screen sets behind it, resolves both through lightColors and darkColors, and fails below
# 4.5:1 (3:1 for 24px, or 18.66px bold), naming file:line and both colours. Reviewed exceptions, none to start, are in
# utils/button-contrast-exceptions.ts. The scanner's own canaries are in the native unit tests (utils/__tests__/button-contrast.test.ts).
# Run on its own vitest config (test:contrast) so a red pair shows once, here, and not also as a failed unit test.
# No device, no node, no browser, and no build: the colour library is the only part of @beanpool/core it reads, and its
# vitest config reads that from source. So it does NOT wait for build (a check that waits holds one of the job slots idle:
# scripts/test-merge-gate.sh's stopped run has room for three such before deploy_preserve), and is done in seconds.
run_check "native_dark_contrast" pnpm --filter beanpool-pillar test:contrast

run_check "lint"          pnpm turbo run lint $TURBO_AUX_ARGS

# Typecheck. `build` is what typechecks most of this repo — server, pwa, core and engine all run
# `tsc` as their build — but apps/native has NO build script (an Expo app is built by EAS, not by
# turbo), so nothing in CI has ever typechecked it. Its 'lint' is eslint, which does not read types.
#
# That is the package where an unchecked type error is most expensive: native changes are verified
# on a standalone build, not a dev client, so the feedback loop is a full rebuild rather than a
# reload. This is a separate task from 'build' precisely so it does not imply an artifact.
run_check "typecheck"     pnpm turbo run typecheck $TURBO_AUX_ARGS

# Every apps/server/src/test-*.ts must be listed in scripts/server-suites.mjs. The suites are script-style,
# so `turbo run test` cannot see them and only that list runs them — which is how 21 suites came to exist
# that CI had never once executed. Cheap, and it is the only check here that fails for something NOT being tested.
run_check "suite_registration" bash scripts/check-suite-registration.sh

# The tool template (scratch/tools/DESIGN-tool-template-fable.md section 2.3, docs/tools-template.md): every folder under
# the three tools roots is a tool registered in all three packages and within its budget in scripts/tools/budgets.json
# (minified JS per app, bundled data, sentences of its own), each problem refused in one sentence. Then the check on
# throwaway trees, the scaffold new-tool.mjs writes type-checked and linted in memory, and the import fence. No build
# needed; seconds.
run_check "tool_budgets" bash -c 'node scripts/tools/check-tool-budgets.mjs && node --test scripts/tools/check-tool-budgets.test.mjs scripts/tools/scaffold.test.mjs scripts/tools/fence.test.mjs'

# deploy.sh wipes each node's project directory on every run and moves data/ and .env aside first.
# When that move nested instead of replacing, the live ledger was buried at data/data/ and the node
# booted on a stale backup's community.key — silently, because both moves were `|| true`. Pure
# shell against a temp dir, so it costs nothing to keep honest.
run_check "deploy_preserve" bash scripts/test-deploy-preserve.sh

# deploy.sh used to hand every server the fleet secrets: a Cloudflare token for the whole beanpool.org zone, the one admin
# password all our servers shared, and the fleet tunnel token in data/tunnel-token (sensitive-data report A8, 2026-09-28).
# This reads deploy.sh, runs it against a stubbed server with sentinel values in its .env, and fails if any of them would
# reach a server. Pure shell against a temp dir; no server is contacted.
run_check "deploy_no_fleet_secrets" bash scripts/test-deploy-no-fleet-secrets.sh

# A target line ending in `loopback` puts that node's ports on 127.0.0.1 and tells it so in docker-compose.override.yml, only
# once every port it publishes is there (Marty, 30 Nov 2026; a stranger reaching a port open on every address arrives from
# the same place as the host's own tunnel). Every port branch x the field x the node's .env, deploy.sh run with ssh and scp
# stubbed; ports read by `docker compose config` where there is one. Pure shell against a temp dir; no server is contacted.
run_check "deploy_loopback_ports" bash scripts/test-deploy-loopback-ports.sh

# deploy.sh called a crash-looping node "✅ deployed" and let tagged images fill qld's disk (2026-09-19).
# Its health wait and disk preflight live in scripts/deploy-lib.sh; this runs them against a URL nothing
# answers and stubbed container/disk state. Local only, a few seconds.
run_check "deploy_health" bash scripts/test-deploy-health.sh

# deploy.sh packed the whole folder it ran from minus a deny-list, so .claude/ (board answers, settings) and scratchpad/
# went to every server (scratch/reviews/FABLE-sec-infra.md M2). It now packs only what git tracks. This runs it in a temp
# git checkout with untracked files beside the tracked ones and no node to deploy to, and reads .dockerignore, which keeps
# a node's data/ and .env out of a build node's Docker build. Pure shell; nothing is contacted.
run_check "deploy_package" bash scripts/test-deploy-package.sh

# The report below has to NAME what failed. On PR #1065 it did not: the Failure Details block prints the
# last 150 lines of the failing task, and a Testing Library failure buries the `FAIL <file> > <test>` line
# under its own DOM dump, so a run that failed 1 of 723 tests never said which one and was re-run as a
# flake. This runs scripts/test-all-lib.sh against captured vitest and server-suite output. Pure shell,
# instant, and it is the only check here that tests this script rather than the product.
run_check "fail_summary" bash scripts/test-failing-tests-summary.sh

# A Mac's run rests on this script's green record, scripts/test-all-merge-check.sh and scripts/test-all-pr.sh, and
# on check-deps-installed.mjs telling a stale install from broken code. This runs all four against a throwaway
# repository with a stub `gh` (no GitHub, no network). A few seconds.
# scripts/sync-pr.test.mjs: scripts/sync-pr.sh and the word-catalog merge driver against a throwaway origin and a stub gh.
run_check "merge_gate" bash -c 'bash scripts/test-merge-gate.sh && node --test scripts/sync-pr.test.mjs'

# Undeclared imports & dependency boundary guard. Ensures every bare module import in each package the
# Dockerfile builds — core, engine, PWA, manager and the server (its src/test-*.ts included, because the
# server's tsc compiles them) — is declared in that package's own package.json. Our .npmrc sets
# node-linker=hoisted, so an undeclared import still resolves here from the root node_modules and this
# suite goes green; the Docker build copies no .npmrc and fails instead. That is #1075: a server test file
# imported multiformats, nothing here noticed, and no image built for main across seven merges.
run_check "undeclared_imports" node scripts/check-undeclared-imports.mjs

# No new raw SQL writes to accounts.balance: beans move through the ledger functions, which pair every debit with its
# credit. The places that write one today are a per-file baseline in the script; a new one fails until a PR raises
# that baseline and says why. Instant.
run_check "balance_writes" node scripts/check-balance-writes.mjs

# No community of ours named in the product's code (Marty, 14 Nov 2026: "I want the code clean for people using it out in
# the world"): our communities' names and our servers' addresses fail in apps/, packages/ and workers/, beyond a per-file
# baseline of what later slices still clear (scripts/no-node-names-baseline.json, lowered only). The global community's
# address lives in core's beanpool-defaults.ts alone. The test shows the check can fail. Instant.
run_check "no_node_names" bash -c 'node scripts/check-no-node-names.mjs && node --test scripts/check-no-node-names.test.mjs'

# Known flaky test shapes do not land (Marty, 15 Nov 2026: "stop the known flaky test shapes landing"): a focus read straight
# after an await that is not act(), outside waitFor (#3161); a time the test measured held under fixed milliseconds (#3166:
# hold it to a baseline measured in the same run); rows that each read the clock for a field the product sorts by (the
# notice bell, 15 Nov). Today's hits are a per-file ceiling (scripts/flake-patterns-ceiling.json) that only falls; a new hit
# that is not the shape takes `// flake-ok(<rule>): <why>`. The test plants a bad and a good sample for each rule. Seconds.
run_check "flake_patterns" bash -c 'node scripts/flake-patterns.mjs && node --test scripts/flake-patterns.test.mjs'

# A migration file that is on origin/main has run on the live registrar and will never run there again, so an edit
# to it reaches only new databases. New numbered files only. Instant; with no origin/main it reports as skipped, not as a
# pass, and CI's shard fetches origin/main for it (.github/workflows/ci.yml, "Fetch origin/main").
run_check "migration_steps" bash scripts/check-migrations-unchanged.sh

# The public directory (front doors S13): the directory-register Edge Function rules (supabase/functions/directory-register/
# rules.ts: our test servers refused with the 403 sentence, the signed unlist and its two fields, the 5-minute window) and
# the directory_listed view and the 30-day purge, read from their SQL. Instant. tsx loads rules.ts, so the command is in
# its own script: the merge gate's harness (scripts/test-all-continue.sh) has no node_modules and stubs every script.sh.
run_check "directory_register" bash scripts/test-directory-register.sh

# Every GitHub workflow pins its actions to a full commit SHA, says what its token may do, and gates the job that moves
# the image's :latest or makes a Release on the `release` environment (Marty approves each release). The tests check
# the repository's workflows and each edit the check exists to catch. check-ci-shards.test.mjs: every check here runs in
# exactly one of CI's shards (.github/workflows/ci.yml), the required check's name is on the aggregate job alone, and the
# merge queue's ruleset and trigger are what the gate rests on. scripts/merge-queue: the board, requeue, tripwire and self-test
# against a stand-in gh and a throwaway origin; selftest.test.mjs is the test the self-test's throwaway PRs make fail.
# scripts/lanes/preflight.test.mjs: a lane's pre-PR run reads the checks shard from ci.yml, the steps a diff calls for, and
# the runner failing on a red step and only ever waiting for the heavy-test lock. Seconds.
# scripts/lanes/test/pr-state.test.mjs: the director's read-only PR state against recorded GitHub answers. Seconds.
run_check "workflows" node --test scripts/check-workflows.test.mjs scripts/check-ci-shards.test.mjs scripts/merge-queue/merge-queue.test.mjs scripts/merge-queue/selftest.test.mjs scripts/lanes/preflight.test.mjs scripts/lanes/test/pr-state.test.mjs

# No page in apps/ asks Google for a font: the web app, Settings, the website and its guide serve their own files
# (with their licences), and the node's document policies allow fonts from the node only. Instant.
run_check "no_google_fonts" node --test scripts/no-google-fonts.test.mjs

# No float comes back into the money code (DESIGN-atomic-beans-fable.md T10): no REAL money column in schema.sql, no
# toFixed, * 100) / 100, dust threshold, old fee rate or Number(amount) in a money file. Instant.
run_check "no_float_money" node --test scripts/no-float-money.test.mjs

# A bit of a key is never a name: where no name is known both apps say plain words ("An enterprise", "A member"). Instant.
run_check "no_key_as_name" node --test scripts/no-key-as-name.test.mjs

# The website follows the visitor's light or dark setting (Marty, 15 Oct 2026). Its every colour is in style.css's two
# sets, and each light value is its role in core's brand-colours.ts (it reads core's dist, so it starts once build has
# finished; instant). Then every page in headless Chromium, both themes, 320 and 1280 px: words under 4.5:1 (3:1 large)
# fail, in light and in dark. No network; about a minute.
run_website_colours() {
  wait_for_build || return 1
  node --test scripts/website-colours.test.mjs
}
run_check "website_colours" run_website_colours

# Dark's doodle tiles and header banner (slice T5; Marty, 12 Nov 2026: "Dark has no green"), baked by
# scripts/bake-dark-doodle.mjs: each tile's ground is the library's brandGrounds('night').doodle.ground (to one level, which a
# lossy tile cannot beat), the doodle stands off it as far as Classic dark's does, nothing is green, no file is bigger than
# the Classic one it stands in for, and the banner's gaps are web.banner under the header's wash. Reads core's dist, so it
# starts once build has finished; about two seconds. No network, no browser.
run_dark_doodle() {
  wait_for_build || return 1
  node --test scripts/dark-doodle.test.mjs
}
run_check "dark_doodle" run_dark_doodle
run_check "website_contrast_light" bash -c 'pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium && node scripts/website-contrast.mjs --theme=light'
run_check "website_contrast_dark"  bash -c 'pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium && node scripts/website-contrast.mjs --theme=dark'
# beanpool.org/status, the public status line of our servers (mothership slice A8): drawn from a stubbed status.json at
# 320 px, light and dark, each state in words and its token colour, nothing wider than the screen; a late, missing or
# unknown status said in words; nothing from the status drawn as markup. Off CI its Chromium is the one
# website_contrast_light installs, so it starts once that has finished (on CI Chromium is installed upfront and it does
# not wait). Seconds.
run_website_status() {
  wait_for_check website_contrast_light
  node --test scripts/website-status.test.mjs
}
run_check "website_status" run_website_status
# beanpool.org/global, the link to the global community: every link on it is https and ours, the Play referrer reads
# global=1, its script sends each kind of visitor where the global-entry design says, and the iPhone app claims it. Instant.
run_check "website_global_link" node --test scripts/website-global-link.test.mjs
# beanpool.org/android, the direct APK download (front doors S5): one release from apps/website-src/android-apk.json on
# every language's page, the signing key the site already names for App Links, no translation made stale by a release,
# the home page's and /global's lines to it; drawn at 320 px with text at 130 %, light and dark. Off CI its Chromium is
# the one website_contrast_light installs, so it starts once that has finished (on CI Chromium is installed upfront and
# it does not wait). Seconds.
run_website_android() {
  wait_for_check website_contrast_light
  node --test scripts/website-android.test.mjs
}
run_check "website_android" run_website_android
# beanpool.org/start, "Start a community" on its own page (Marty, 29 Oct 2026): in all 25 languages, the sections in order,
# the home page a teaser with a button and no install code (and still id="run-a-node" for the released apps' and
# socialism.org's link), no page linking the old anchor, the apps' address a page in the tree; drawn at 320 px with text at
# 130 %, light and dark. Off CI its Chromium is the one website_contrast_light installs, so it starts once that has
# finished (on CI Chromium is installed upfront and it does not wait). Seconds.
run_website_start() {
  wait_for_check website_contrast_light
  node --test scripts/website-start.test.mjs
}
run_check "website_start" run_website_start
# Every internal link on the website reaches a page in the tree (S0: no link to beanpool.org/android before its page),
# and every domain name in an English page's words is a link. Instant. Also the sign-in return pages (apps/website/auth,
# the web app's /auth/facebook.html): generated, English unchanged, each picks the member's language and always bounces.
run_check "website_links" node --test scripts/website-links.test.mjs scripts/website-domain-links.test.mjs scripts/website-auth-bounce.test.mjs scripts/website-seo.test.mjs

# website-s6: every page in the 24 languages, hreflang, footer row, read in banner, RTL, check
run_website_lang() {
  wait_for_check website_contrast_dark
  node --test scripts/website-lang.test.mjs
}
run_check "website_lang" run_website_lang

# setup-backup.mjs against a stand-in primary on localhost: a password refused for needing two-factor sign-in (step 7c)
# prints the primary's words and the way out. Instant.
run_check "setup_backup" node --test scripts/setup-backup.test.mjs

# The owner scripts that send an automation token (bootstrap-community-eggs, grant-operator, the shared token check)
# against a stand-in node on localhost. Instant.
run_check "token_scripts" node --test scripts/automation-token.test.mjs scripts/bootstrap-community-eggs.test.mjs scripts/grant-operator.test.mjs scripts/credential-redirects.test.mjs scripts/rotate-node-env.test.mjs

# The team's Reddit inbox fetch (scripts/reddit-inbox.mjs, apps/reddit-watcher/TRIAGE.md) against a stand-in ntfy on
# localhost: one read a run, each item kept once, the topic file kept private and never printed. A second.
run_check "reddit_inbox" node --test scripts/reddit-inbox.test.mjs

# The flake tools (scripts/flakes/): record.mjs reads captured CI job logs onto the flake ledger and says SECOND-HIT, through
# a fake gh that serves them; stress.sh picks main's changed tests and runs them under its lock, clock and budget rules,
# with a fake runner and `sleep` as the load. A mutant per rule. About 75 s, mostly waiting.
run_check "flake_tools" node --test scripts/flakes/record.test.mjs scripts/flakes/stress.test.mjs

# The words layer (translation, DESIGN-translation-fable.md S0): every t()/tn() call is a whole sentence written as a
# literal, every catalog keeps the English placeholders and its language's plural forms, and the English a member reads
# outside t() (JSX text, text props, alerts) does not grow past scripts/words/lint-baseline.json. A second or two.
run_check "words" node --test scripts/words/words.test.mjs

# Security / Secrets Guard
run_check "secrets_guard" bash -c '
  # Check 1: Stripe / payment tokens
  if grep -rE "sk_test_|sk_live_|pk_live_" apps/ packages/ --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=build --exclude-dir=.build --exclude-dir=.expo 2>/dev/null; then
    echo "❌ Error: Hardcoded secret keys found in codebase" && exit 1
  fi

  # Check 2: Tracked secret or environment files
  TRACKED_SECRETS=$(git ls-files | grep -iE "(^|/)\.env(\..+)?$|community\.key$|tunnel-token$|pc-api-key\.json$|\.p8$|\.pem$|\.keystore$" | grep -v "\.env\.example$" || true)
  if [ -n "$TRACKED_SECRETS" ]; then
    echo "❌ Error: Tracked secret file(s) found in git: $TRACKED_SECRETS" && exit 1
  fi

  # Check 3: Inventoried secret keys assigned hardcoded values in tracked files
  INVENTORIED_KEYS="ADMIN_PASSWORD|BACKUP_ADMIN_PASSWORD|ADMIN_SECRET|CF_API_TOKEN|CF_TUNNEL_TOKEN|CLOUDFLARE_API_KEY|CLOUDFLARE_API_TOKEN|TIKTOK_CLIENT_SECRET|INSTAGRAM_APP_SECRET|INSTAGRAM_CLIENT_SECRET|BACKUP_REPLICATION_TOKEN"
  LEAKS=$(git grep -nE "^[[:space:]]*(-[[:space:]]+)?(export[[:space:]]+)?($INVENTORIED_KEYS)=" 2>/dev/null | grep -vE "=['\''\"]?\\$\\{[A-Za-z0-9_]+(:-)?\\}['\''\"]?$" | grep -vE "(\.env\.example|apps/server/README\.md|deploy\.sh|docs/|apps/registrar/\.dev\.vars|scripts/bootstrap-community-eggs\.mjs|scripts/grant-operator\.mjs)" || true)
  if [ -n "$LEAKS" ]; then
    echo "❌ Error: Hardcoded assignment to inventoried secret key found in tracked file:" && echo "$LEAKS" && exit 1
  fi

  # Check 4: Container log caps on every compose file
  node scripts/check-compose-log-caps.mjs || exit 1

  # Check 5: the one-file install for rented servers (install/) still matches docker-compose.yml
  node --test scripts/install-files.test.mjs || exit 1
'

# Wait for parallel checks and collect results
PASS=0
FAIL=0
FAILED_NAMES=()

for i in "${!PIDS[@]}"; do
  wait "${PIDS[$i]}" 2>/dev/null || true
  NAME="${NAMES[$i]}"
  RC=1
  if [ -f "$LOGDIR/$NAME.rc" ]; then
    read -r RC < "$LOGDIR/$NAME.rc"
  fi
  if [ "$RC" = "0" ]; then
    # A check with nothing to compare exits 0, so PASS would hide it: run on GitHub with no origin/main, migration_steps
    # read as a pass in 0 s on every pull request. It prints "⚪ SKIP: <why>" (turbo and node --test may put a prefix before
    # it), and is then reported as skipped, with the reason, and a run with one records no green.
    SKIP_WHY=$(grep -aF -m1 '⚪ SKIP: ' "$LOGDIR/$NAME.log" | sed 's/.*⚪ SKIP: //' | cut -c1-160)
    if [ -n "$SKIP_WHY" ]; then
      echo "$SKIP_WHY" > "$LOGDIR/$NAME.skip"
      SKIPPED_NAMES+=("$NAME")
    else
      PASS=$((PASS + 1))
    fi
  else
    FAIL=$((FAIL + 1))
    FAILED_NAMES+=("$NAME")
  fi
done

# ── Report ──────────────────────────────────────────────
echo ""
echo "╔══════════════════════════════════════════╗"
echo "║          BEANPOOL TEST-ALL REPORT        ║"
echo "╠══════════════════════════════════════════╣"

for i in "${!NAMES[@]}"; do
  NAME="${NAMES[$i]}"
  [ -f "$LOGDIR/$NAME.skip" ] && continue
  STATUS="✅ PASS"
  RC=1
  if [ -f "$LOGDIR/$NAME.rc" ]; then
    read -r RC < "$LOGDIR/$NAME.rc"
  fi
  if [ "$RC" != "0" ]; then
    STATUS="❌ FAIL"
  fi
  # Wall clock, and the offset from the start of the run at which this check began. The pair is
  # what makes the load legible: which checks were actually running at the same time, and which
  # one is the long pole everything else is hiding behind. A check killed before it could write
  # its own .dur simply prints no timing rather than a wrong one.
  TIMING=""
  if [ -f "$LOGDIR/$NAME.dur" ]; then
    read -r CHECK_AT CHECK_FOR < "$LOGDIR/$NAME.dur"
    TIMING="$(fmt_secs "$CHECK_FOR")  (started +$(fmt_secs "$CHECK_AT"))"
  fi
  printf "║  %-16s %s  %s\n" "$NAME" "$STATUS" "$TIMING"
done

for sn in "${SKIPPED_NAMES[@]}"; do
  SKIP_WHY=$(cat "$LOGDIR/$sn.skip" 2>/dev/null)
  printf "║  %-16s ⚪ SKIPPED  %s\n" "$sn" "$SKIP_WHY"
  # On the run's page too: a green shard with a skip inside is a warning there, not a tick and nothing else.
  [ -z "${GITHUB_ACTIONS:-}" ] || [ -z "$SKIP_WHY" ] || echo "::warning title=test-all skipped $sn::$SKIP_WHY"
done

WALL=$(($(date +%s) - RUN_START))
echo "╠══════════════════════════════════════════╣"
printf "║  Total: %d passed, %d failed, %d skipped\n" "$PASS" "$FAIL" "${#SKIPPED_NAMES[@]}"
printf "║  Wall clock: %s (max %d parallel jobs)\n" "$(fmt_secs $WALL)" "$MAX_CONCURRENT_JOBS"
echo "╚══════════════════════════════════════════╝"

# The server suites' own timing: their wall clock, the pool and the slowest runs (scripts/run-server-suites.mjs).
if [ -f "$LOGDIR/server_suites.summary" ]; then
  echo ""
  cat "$LOGDIR/server_suites.summary"
fi

# Failure details. A plain tail of each log is not enough for the turbo checks: `turbo run test`
# writes every package into one log, so when one package fails and others finish after it, its
# error scrolls out of the tail — a failing PWA test once had to be diagnosed by re-running it.
# So for a turbo check, print the failing TASK'S own output, found by the `Failed:` summary line.
#
# Turbo writes two layouts and both must be read. Locally every line is prefixed `pkg:task: `.
# Under GitHub Actions it groups instead: each task is one unprefixed block, a passing one wrapped
# in ::group::pkg:task … ::endgroup::, a failing one under a bare (coloured) `pkg:task` line.
# Anything not recognised falls back to the old tail, so this can never show less than before.
FAILED_TASK_LINES=150

turbo_failed_tasks() {
  # "Failed:    @beanpool/pwa#test, @beanpool/core#test"  ->  one pkg#task per line
  sed "s/$(printf '\033')\[[0-9;]*[A-Za-z]//g" "$1" | sed -n 's/^[[:space:]]*Failed:[[:space:]]*//p' | tr ', ' '\n\n' | grep '#'
}

turbo_task_output() {
  local log="$1" want="$2" headers="$3"
  awk -v esc="$(printf '\033')" -v want="$want" -v headers="$headers" '
    BEGIN { n = split(headers, h, " "); for (i = 1; i <= n; i++) failed[h[i]] = 1 }
    { line = $0; gsub(esc "\\[[0-9;]*[A-Za-z]", "", line) }
    index(line, want ": ") == 1 { print substr(line, length(want) + 3); next }
    line == want || line == "::group::" want { inside = 1; next }
    inside && (line ~ /^::(end)?group::/ || line ~ /^ Tasks: / || (line in failed)) { inside = 0 }
    inside && line !~ /^::/ { print line }
  ' "$log"
}

if [ $FAIL -gt 0 ]; then
  echo ""
  echo "──── Failure Details ────"
  for fn in "${FAILED_NAMES[@]}"; do
    echo ""
    echo "━━━ $fn ━━━"
    # The server suites print one section per failing run after this marker (its log, or its ✗ lines and last 200
    # lines), ending with the roll-up. A plain tail would show only the last run and the per-run time table.
    if [ "$fn" = "server_suites" ] && grep -q '^──── Failing server suites' "$LOGDIR/$fn.log"; then
      failing_tests_summary < "$LOGDIR/$fn.log"
      sed -n '/^──── Failing server suites/,$p' "$LOGDIR/$fn.log" | tail -n 400
      continue
    fi
    shown=0
    unread=0
    tasks=$(turbo_failed_tasks "$LOGDIR/$fn.log")
    if [ -n "$tasks" ]; then
      headers=$(echo $tasks | tr '#' ':')   # space-separated: BSD awk refuses a newline in -v
      for task in $tasks; do
        out=$(turbo_task_output "$LOGDIR/$fn.log" "$(echo "$task" | tr '#' ':')" "$headers")
        if [ -z "$out" ]; then unread=1; continue; fi
        total=$(printf '%s\n' "$out" | wc -l | tr -d ' ')
        if [ "$total" -gt $FAILED_TASK_LINES ]; then
          echo "── $task (last $FAILED_TASK_LINES of its $total lines) ──"
        else
          echo "── $task ──"
        fi
        # The names FIRST, from the task's FULL output, because the tail below may not contain them:
        # a failure whose error carries a long dump pushes its own `FAIL <file> > <test>` line out.
        printf '%s\n' "$out" | failing_tests_summary
        printf '%s\n' "$out" | tail -n $FAILED_TASK_LINES
        shown=1
      done
    fi
    # Same for a check turbo did not run: its whole log is the one to read the names out of.
    if [ $shown -eq 0 ] || [ $unread -eq 1 ]; then
      failing_tests_summary < "$LOGDIR/$fn.log"
      tail -40 "$LOGDIR/$fn.log"
    fi
  done
  echo ""
  keep_logs
fi

# Cleanup
[ -n "$LOGDIR" ] && rm -rf "$LOGDIR"

# The local record (scripts/test-all-lib.sh): only an --all run, not --fast or narrowed by TEST_ALL_ONLY, in which
# every check ran and passed.
if [ $FAIL -eq 0 ] && [ $ALL_REQUESTED -eq 1 ] && [ $FAST -eq 0 ] && [ -z "$TEST_ALL_ONLY" ] && [ ${#SKIPPED_NAMES[@]} -eq 0 ]; then
  echo ""
  record_green_run "$WALL"
fi

# Exit with failure if anything failed
[ $FAIL -eq 0 ] || exit 1

# On GitHub a skip is a failure: GitHub is the gate, a shard's exit is all the required check reads, and a check that
# compared nothing has proved nothing. Off GitHub a skip already costs the run its green record, above.
if [ -n "${GITHUB_ACTIONS:-}" ] && [ ${#SKIPPED_NAMES[@]} -gt 0 ]; then
  echo "❌ Skipped on GitHub, which is the merge gate: ${SKIPPED_NAMES[*]}. A check that compared nothing is not a pass."
  exit 1
fi
