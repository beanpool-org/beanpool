#!/bin/zsh
# selftest.sh — prove lib.sh's stages, watchdog and gates against fake agy / claude / gh / ssh.
#
# Touches no real model, PR, GitHub repo or node: the fakes in test/fake/ are first on PATH (and named explicitly
# via LANE_AGY_BIN / LANE_CLAUDE_BIN), the git "origin" is a bare repo in a temp dir, and deploy.sh is a fake
# committed to that temp repo. Timings are shrunk so the whole run takes about four minutes.
#
#   zsh scripts/lanes/test/selftest.sh          (LANE_SELFTEST_KEEP=1 keeps the temp dir for inspection)
HERE=${0:A:h}
LIB=${HERE:h}/lib.sh
T=$(mktemp -d "${TMPDIR:-/tmp}/lanes-selftest.XXXXXX") || exit 1
T=${T:A}
KEEP=$LANE_SELFTEST_KEEP
unset -m 'LANE_*'   # a run from inside a lane inherits its models, briefs and rules; the defaults are what is under test

export PATH="$HERE/fake:$PATH"
export FAKE_STATE=$T/fake; mkdir -p "$FAKE_STATE"
export GIT_AUTHOR_NAME=selftest GIT_AUTHOR_EMAIL=selftest@example.invalid GIT_COMMITTER_NAME=selftest GIT_COMMITTER_EMAIL=selftest@example.invalid

# ── a throwaway repo with a bare "origin" ──
git init -q --bare "$T/origin.git"
git init -q -b main "$T/repo"
print -l '.claude/' 'scratch/' '.env' > "$T/repo/.gitignore"
print -l '#!/bin/bash' 'echo "fake deploy.sh args=$* DEPLOY_TAG=$DEPLOY_TAG DEPLOY_PULL=$DEPLOY_PULL" >> "$FAKE_STATE/deploy.calls"' > "$T/repo/deploy.sh"
# The test node's line ends in a 7th field, as deploy.sh allows (loopback): deploy_main must still find its compose project.
print -l '10:mullum:192.0.2.10:mullum.example:root:BeanPool-Mullum' '11:test:192.0.2.11:test.example:root:BeanPool-Test:loopback' > "$T/repo/deploy-targets.conf"
git -C "$T/repo" add .gitignore deploy.sh deploy-targets.conf
git -C "$T/repo" commit -qm "selftest base"
git -C "$T/repo" remote add origin "$T/origin.git"
git -C "$T/repo" push -q origin main

export LANE_REPO=$T/repo LANE_NAME=selftest LANE_STATE=$T/state LANE_LOCK_DIR=$T/locks LANE_GH_REPO=example/fake
export LANE_AGY_BIN=$HERE/fake/agy LANE_CLAUDE_BIN=$HERE/fake/claude
export LANE_POLL_SECS=1 LANE_IDLE_OUTPUT_SECS=4 LANE_IDLE_WT_SECS=3 LANE_WAIT_SECS=1 LANE_WAIT_TRIES=3
export LANE_CAPACITY_WAIT_SECS=1 LANE_GH_BACKOFF_SECS=0 LANE_KILL_GRACE_SECS=1 LANE_LOCK_POLL_SECS=1
export LANE_DECIDE_PROBE_TRIES=2 LANE_DECIDE_PROBE_SECS=0 LANE_CI_SECS=0 LANE_IMAGE_SECS=0 LANE_DEPLOY_SETTLE_SECS=0 LANE_GREEN_SECS=0
source "$LIB"
setopt allexport   # FAKE_* and LANE_* assignments below must reach the fake binaries

PASS=0; FAILS=0; LOG=
check(){ # DESCRIPTION COMMAND...
  local d=$1; shift
  if "$@"; then print -r -- "    ✓ $d"; PASS=$((PASS+1)); else print -r -- "    ✗ $d"; FAILS=$((FAILS+1)); fi; }
logged(){ grep -qF -- "$1" "$LOG"; }
not_logged(){ ! grep -qF -- "$1" "$LOG"; }
calls(){ local c; c=$(grep -c -- "$2" "$FAKE_STATE/$1" 2>/dev/null); print ${c:-0}; }
dead(){ ! kill -0 "$1" 2>/dev/null; }
scenario(){ # TITLE — resets the fakes' state; the scenario's lane log goes to $LOG
  print; print -r -- "━━ $1"
  rm -rf "$FAKE_STATE"; mkdir -p "$FAKE_STATE"
  LOG=$T/scenario-$((++SCEN)).log; : > "$LOG"
  unset FAKE_AGY_MODE FAKE_AGY_PROBE_FAILS FAKE_CLAUDE_MODE FAKE_CLAUDE_PROBE_FAILS FAKE_GH_DOWN FAKE_GH_COMMENTS_DOWN FAKE_GH_RUNS_DOWN FAKE_GH_LABEL_DOWN FAKE_GH_PR FAKE_REVIEW_POSTS FAKE_EARLY_POSTS FAKE_SSH_REVISION FAKE_SSH_SYMBOL
  unset LANE_DECIDE_FALLBACK_MODEL LANE_DECIDE_MODEL
  LANE_BUILD_BACKEND=agy; LANE_REVIEW_BACKEND=agy; LANE_DECIDE_BACKEND=claude
  LANE_GREEN_TRIES=6; LANE_GREEN_NONE_TRIES=3
  LANE_WT=$T/repo/.claude/worktrees/lane-selftest; CLEAN=; PR=; }
show(){ sed 's/^/    │ /' "$LOG"; }
SCEN=0

# ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
scenario "1. agy stage succeeds (report mentions '429' and 'rate limit' — must not read as a failure)"
{ stage BUILD-1 60m "Build the thing on branch feat/x." ; rc=$?; } >> "$LOG" 2>&1
show
check "stage returned 0"                         [ "$rc" = 0 ]
check "STAGE_OK=1, STAGE_IDLEKILL=0"             [ "$STAGE_OK:$STAGE_IDLEKILL" = 1:0 ]
check "agy ran once"                             [ "$(calls agy.calls '^run')" = 1 ]
check "explicit model gemini-4-hydrogen-high, --print-timeout 60m, stream-json" grep -q "model=gemini-4-hydrogen-high timeout=60m format=stream-json" "$FAKE_STATE/agy.calls"
check "ran inside the lane worktree with the agy rules and WT_INT appended" grep -q "cwd=$LANE_WT rules=yes wtint=yes" "$FAKE_STATE/agy.calls"
check "no quota wait"                            not_logged "waiting for agy"

scenario "2. agy idle-hang: banner, quiet output AND quiet worktree → kill the whole tree, never retry"
FAKE_AGY_MODE=idlehang
{ stage BUILD-2 60m "Build the thing." ; rc=$?; } >> "$LOG" 2>&1
show
check "STAGE_IDLEKILL=1"                          [ "$STAGE_IDLEKILL" = 1 ]
check "STAGE_OK=1 (an idle-kill is not a failure; the gates decide)" [ "$STAGE_OK" = 1 ]
check "the agy run's child process was killed too" dead "$(cat "$FAKE_STATE/agy.child")"
check "the brief was NOT retried"                 [ "$(calls agy.calls '^run')" = 1 ]
check "no quota wait after an idle-kill"          not_logged "waiting for agy"

scenario "3. agy idle banner with quiet output but a BUSY worktree → left alone"
FAKE_AGY_MODE=idlebusy
{ stage BUILD-3 60m "Build the thing." ; rc=$?; } >> "$LOG" 2>&1
show
check "not killed"                               [ "$STAGE_IDLEKILL:$STAGE_OK" = 0:1 ]
check "watchdog said it was leaving it alone"    logged "leaving it alone"

scenario "4. agy quota failure → probe until the model answers → retry succeeds"
FAKE_AGY_MODE=quota_once FAKE_AGY_PROBE_FAILS=1
{ stage BUILD-4 60m "Build the thing." ; rc=$?; } >> "$LOG" 2>&1
show
check "stage ended OK on attempt 2"              [ "$rc:$STAGE_OK" = 0:1 ]
check "logged the failure verdict as quota"      logged "verdict=quota"
check "waited for agy"                           logged "waiting for agy (quota reset"
check "a failed probe was reported"              logged "agy still unavailable"
check "resumed after a successful probe"         logged "agy probe OK"
check "two real runs, two probes"                [ "$(calls agy.calls '^run'):$(calls agy.calls '^probe')" = 2:2 ]

scenario "5. agy 503 no-capacity → loud, NOT a quota wait, marker re-read, retry"
FAKE_AGY_MODE=capacity_once
{ stage BUILD-5 60m "Build the thing." ; rc=$?; } >> "$LOG" 2>&1
show
check "stage ended OK"                           [ "$rc:$STAGE_OK" = 0:1 ]
check "NO CAPACITY logged"                       logged "NO CAPACITY"
check "no quota probe"                           [ "$(calls agy.calls '^probe')" = 0 ]

scenario "6. count() when GitHub does not answer → -1 after 4 tries"
FAKE_GH_DOWN=1
n=$(count 42)
print -r -- "    │ count 42 → $n"
check "count returned -1 (not 0)"                [ "$n" = -1 ]
check "gh api was tried 4 times"                 [ "$(calls gh.calls '^gh api')" = 4 ]
check "count of a non-number is -1 without calling GitHub" [ "$(count '')" = -1 ]

scenario "7. review gate refuses -1: the review ran, but the comment count is unavailable → NOT clean"
FAKE_GH_DOWN=1 FAKE_GH_PR=42
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "refused on the unavailable count"         logged "comment count unavailable (GitHub API) — NOT clean"
check "no deciding pass started"                 [ "$(calls claude.calls '^run')" = 0 ]

scenario "8. review gate refuses an idle-killed review even with good counts → NOT clean"
FAKE_AGY_MODE=idlehang FAKE_GH_PR=42; print 3 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "refused because the review did not run cleanly" logged "DID NOT RUN cleanly (ok=1 idlekill=1"

scenario "9. positive control: early pass clean → deciding pass (headless Claude, Fable) clean → CLEAN=1"
FAKE_GH_PR=42; print 3 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "deciding model was probed first"          grep -q "probe 1 model=claude-opus-5-5" "$FAKE_STATE/claude.calls"
check "deciding pass ran on claude-opus-5-5, permission-mode auto, stream-json --verbose" grep -q "^run 1 model=claude-opus-5-5 .*perm=auto format=stream-json verbose=yes" "$FAKE_STATE/claude.calls"
check "decide lock released"                     [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "10. deciding pass that finds new defects → NOT clean, nothing merged"
FAKE_GH_PR=42 FAKE_REVIEW_POSTS=2 LANE_MERGE=1; print 3 > "$FAKE_STATE/comments"
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
LANE_MERGE=0
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "no merge attempted"                       [ ! -e "$FAKE_STATE/merges" ]

scenario "11. decide_pass refuses -1 before deciding → no stage, no merge"
FAKE_GH_COMMENTS_DOWN=1 LANE_MERGE=1
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
LANE_MERGE=0
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "refused to decide blind"                  logged "refusing to decide blind"
check "no deciding stage ran"                    [ "$(calls claude.calls '^run')" = 0 ]
check "no merge attempted"                       [ ! -e "$FAKE_STATE/merges" ]
check "decide lock released"                     [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "12. deciding model never answers the probe → PR held, not decided on anything cheaper"
FAKE_CLAUDE_PROBE_FAILS=99; print 3 > "$FAKE_STATE/comments"
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=0 and no stage ran"                 [ "$CLEAN:$(calls claude.calls '^run')" = 0:0 ]
check "held for the maintainer"                  logged "left open for the maintainer"
check "decide lock released"                     [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "13. deciding pass that only succeeded on the FALLBACK model → DOWNGRADED, NOT clean"
FAKE_CLAUDE_MODE=fail_fable LANE_DECIDE_FALLBACK_MODEL=claude-sonnet-5-5; print 3 > "$FAKE_STATE/comments"
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
check "STAGE_DOWNGRADED=1, CLEAN=0"               [ "$STAGE_DOWNGRADED:$CLEAN" = 1:0 ]
check "logged VERIFY THIS PR BY HAND (watch.sh wakes on it)" logged "VERIFY THIS PR BY HAND"

scenario "14. headless Claude build: --worktree, exits when the model stops, promised report, orphan killed"
LANE_BUILD_BACKEND=claude LANE_WT=$T/repo/.claude/worktrees/lane-claude
FAKE_CLAUDE_MODE=promise
{ stage BUILD-14 60m "Build the thing on feat/y." ; rc=$?; } >> "$LOG" 2>&1
show
check "stage OK, not treated as a hang"          [ "$rc:$STAGE_OK:$STAGE_IDLEKILL" = 0:1:0 ]
check "invoked with --worktree lane-claude, claude-opus-5, auto, stream-json, --verbose, from the repo root" grep -q "^run 1 model=claude-opus-5 worktree=lane-claude perm=auto format=stream-json verbose=yes cwd=$T/repo rules=yes" "$FAKE_STATE/claude.calls"
check "warned about the promised report"         logged "promising a later report"
check "the backgrounded process it left was killed" dead "$(cat "$FAKE_STATE/claude.orphan")"
check "logged the leftover kill"                 logged "left 1 process(es) running after it exited"
{ stage BUILD-14-CONTINUE 60m "Continue." ; } >> "$LOG" 2>&1
check "a second stage reuses the existing worktree (cwd, no --worktree)" grep -q "^run 2 .*worktree=none .*cwd=$LANE_WT " "$FAKE_STATE/claude.calls"

scenario "15. headless Claude usage limit → probe → retry"
LANE_BUILD_BACKEND=claude LANE_WT=$T/repo/.claude/worktrees/lane-claude
FAKE_CLAUDE_MODE=quota_once FAKE_CLAUDE_PROBE_FAILS=1
{ stage BUILD-15 60m "Build." ; rc=$?; } >> "$LOG" 2>&1
show
check "stage OK on retry"                        [ "$rc:$STAGE_OK" = 0:1 ]
check "waited for claude"                        logged "waiting for claude (quota reset"

scenario "16. stopping a lane kills its whole process tree"
print -l '#!/bin/zsh' 'sleep 600 &' '( sleep 600 & wait ) &' 'wait' > "$T/run-selftestlane.sh"
zsh "$T/run-selftestlane.sh" &
sleep 2
tree=($(lane_descendants $(lane_pids selftestlane)))
print -r -- "    │ tree before stop: ${#tree} process(es): $tree"
{ lane_stop selftestlane; } >> "$LOG" 2>&1
show
alive=0; for p in $tree; do kill -0 "$p" 2>/dev/null && alive=$((alive+1)); done
check "tree had script + children + grandchildren (>=4)" [ "${#tree}" -ge 4 ]
check "every process in the tree is gone"        [ "$alive" = 0 ]
wait 2>/dev/null

scenario "17. deploy_main refusals: no node, no symbol, live node, missing .env"
{ deploy_main "" someSymbol; r1=$?; deploy_main 11 ""; r2=$?; deploy_main 10 someSymbol; r3=$?; deploy_main 11 someSymbol; r4=$?; } >> "$LOG" 2>&1
show
check "no node number → refused"                 eval '[ "$r1" = 1 ] && logged "there is no default node"'
check "no symbol → refused"                      eval '[ "$r2" = 1 ] && logged "needs a SYMBOL"'
check "live node (10 = mullum) → refused"        eval '[ "$r3" = 1 ] && logged "a LIVE community"'
check "no .env in the deploy worktree → refused" eval '[ "$r4" = 1 ] && logged "no .env in the deploy worktree"'
check "deploy.sh never ran"                      [ ! -e "$FAKE_STATE/deploy.calls" ]

scenario "18. deploy_main to the test node: revision label AND symbol both verified"
print "FAKE=1" > "$LANE_DEPLOY_WT/.env"
full=$(git -C "$T/repo" rev-parse origin/main)
FAKE_SSH_REVISION=$full FAKE_SSH_SYMBOL=found FAKE_SSH_PROJECT=beanpool-test   # the project deploy.sh names for BeanPool-Test
{ deploy_main 11 renderEnterpriseMap selftest-ok; rc=$?; } >> "$LOG" 2>&1
show
check "DEPLOY_OK=1"                              [ "$rc:$DEPLOY_OK" = 0:1 ]
check "found the container by project beanpool-test, the 7th field left out" grep -qF "label=com.docker.compose.project=beanpool-test --filter" "$FAKE_STATE/ssh.calls"
check "deploy.sh got node 11 only, DEPLOY_TAG=<7-char sha>, DEPLOY_PULL=1" grep -qx "fake deploy.sh args=11 DEPLOY_TAG=${full[1,7]} DEPLOY_PULL=1" "$FAKE_STATE/deploy.calls"
check "deploy lock released"                     [ ! -e "$LANE_LOCK_DIR/deploy.lock" ]

scenario "19. deploy_main: wrong revision label → NOT verified; right label but symbol missing → NOT verified"
FAKE_SSH_REVISION=0000000000000000000000000000000000000000 FAKE_SSH_SYMBOL=found
{ deploy_main 11 renderEnterpriseMap selftest-badrev; r1=$?; } >> "$LOG" 2>&1
r1ok=$DEPLOY_OK
FAKE_SSH_REVISION=$full FAKE_SSH_SYMBOL=
{ deploy_main 11 renderEnterpriseMap selftest-nosym; r2=$?; } >> "$LOG" 2>&1
show
check "wrong label → DEPLOY_OK=0"                [ "$r1:$r1ok" = 1:0 ]
check "missing symbol → DEPLOY_OK=0"             [ "$r2:$DEPLOY_OK" = 1:0 ]

scenario "20. locks: a lock left by a dead process is broken; a live holder is respected"
mkdir -p "$LANE_LOCK_DIR/deploy.lock"; sleep 0 & deadpid=$!; wait $deadpid; print $deadpid > "$LANE_LOCK_DIR/deploy.lock/pid"
{ lane_lock deploy 0; r1=$?; lane_unlock deploy
  mkdir -p "$LANE_LOCK_DIR/deploy.lock"; print $$ > "$LANE_LOCK_DIR/deploy.lock/pid"
  lane_lock deploy 2; r2=$?; rm -rf "$LANE_LOCK_DIR/deploy.lock"; } >> "$LOG" 2>&1
show
check "stale lock broken and taken"              eval '[ "$r1" = 0 ] && logged "which is gone — breaking it"'
check "live holder respected (gave up after the wait)" [ "$r2" = 1 ]

scenario "21. removing a finished, LOCKED worktree (fsmonitor stop, unlock, remove — each checked); dirty refused"
git -C "$T/repo" worktree add -q --lock -b finished "$T/repo/.claude/worktrees/finished" origin/main
git -C "$T/repo" worktree add -q -b dirty "$T/repo/.claude/worktrees/dirty" origin/main
print "uncommitted" > "$T/repo/.claude/worktrees/dirty/new-file.txt"
{ lane_remove_worktree "$T/repo/.claude/worktrees/finished"; r1=$?; lane_remove_worktree "$T/repo/.claude/worktrees/dirty"; r2=$?; } >> "$LOG" 2>&1
show
check "locked, clean worktree removed"           eval '[ "$r1" = 0 ] && [ ! -e "$T/repo/.claude/worktrees/finished" ]'
check "it was unlocked first"                    logged "worktree: unlocked"
check "dirty worktree refused and still there"   eval '[ "$r2" = 1 ] && [ -d "$T/repo/.claude/worktrees/dirty" ]'

scenario "22. orphan sweep helpers"
check "etime 1-02:03:04 = 93784 s"               [ "$(lane_etime_secs 1-02:03:04)" = 93784 ]
check "etime 12:00:00 = 43200 s"                 [ "$(lane_etime_secs 12:00:00)" = 43200 ]
check "etime 05:09 = 309 s"                      [ "$(lane_etime_secs 05:09)" = 309 ]
check "orphan pattern matches a tsx suite"       eval 'print -r -- "node /x/node_modules/.bin/tsx src/test-ledger.ts" | grep -qE "$LANE_ORPHAN_RE"'
check "orphan pattern ignores an editor"         eval '! print -r -- "/Applications/Antigravity.app/Contents/MacOS/Electron" | grep -qE "$LANE_ORPHAN_RE"'
out=$(lane_sweep_orphans); print -r -- "    │ $out" | head -5
check "sweep runs (list mode)"                   [ -n "$out" ]

scenario "23. start.sh → stop-at-boundary.sh, and watch.sh (event once, then all-lanes-stopped)"
LANES_DIR=${HERE:h}
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "════ CCR-feat/x-1 started (agy role review)"' 'sleep 3' 'log "════ FIX-feat/x-1 started (agy role build)"' 'sleep 600' > "$T/run-selftestfix.sh"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "PR #42 is green and clean — HELD for the maintainer"' 'sleep 600' > "$T/run-selftestheld.sh"
zsh "$LANES_DIR/start.sh" "$T/run-selftestfix.sh" > /dev/null 2>&1 &
zsh "$LANES_DIR/start.sh" "$T/run-selftestheld.sh" > /dev/null 2>&1 &
sleep 2
dup=$(zsh "$LANES_DIR/start.sh" "$T/run-selftestheld.sh" 2>&1)
{ LANE_BOUNDARY_POLL_SECS=1 zsh "$LANES_DIR/stop-at-boundary.sh" selftestfix; r1=$?; } >> "$LOG" 2>&1
fixlog=$(cat "$LANE_STATE/log-selftestfix.txt")
{ LANE_WATCH_SECS=1 zsh "$LANES_DIR/watch.sh"; r2=$?; } >> "$LOG" 2>&1
LANE_WATCH_SECS=1 zsh "$LANES_DIR/watch.sh" > "$T/watch2.out" 2>&1 &
w2=$!
sleep 3
{ zsh "$LANES_DIR/stop.sh" selftestheld; } >> "$LOG" 2>&1
for i in {1..20}; do kill -0 $w2 2>/dev/null || break; sleep 1; done
cat "$T/watch2.out" >> "$LOG"
show
print -r -- "$fixlog" | sed 's/^/    │ log-selftestfix.txt: /'
check "start.sh refuses a lane that is already running" eval '[[ "$dup" == *"already running"* ]]'
check "start.sh logged to scratch/lanes/log-<lane>.txt" eval 'grep -q "FIX-feat/x-1 started" "$LANE_STATE/log-selftestfix.txt"'
check "stop-at-boundary let the review stage pass, stopped at the FIX stage" eval '[ "$r1" = 0 ] && logged "selftestfix stopped at the stage boundary — next stage was:" && logged "FIX-feat/x-1 started"'
check "selftestfix has no processes left"        eval '! (( ${#$(lane_pids selftestfix)} ))'
check "watch.sh woke on the HELD PR"             eval '[ "$r2" = 0 ] && logged "PR HELD FOR THE MAINTAINER on lane selftestheld"'
check "a restarted watch.sh did not re-fire on the same line, and reported all lanes stopped" eval '! kill -0 $w2 2>/dev/null && ! grep -q "PR HELD" "$T/watch2.out" && grep -q "ALL LANES STOPPED" "$T/watch2.out"'
check "watch.sh printed no shell errors"         eval '! grep -qE "bad option|command not found|parse error|read-only" "$T/watch2.out" "$LOG"'
wait 2>/dev/null

scenario "24. item() on a branch that exists without a PR → the PR stage gets the build timeout, the full brief, the build role"
git -C "$T/repo" push -q origin main:refs/heads/feat/nopr
mkdir -p "$T/briefs"; print "Brief for the no-PR item." > "$T/briefs/nopr.md"
# stage is spied on (one directory per call, one file per argument) and review stubbed: this is about what item()
# passes, not about running agents. A subshell keeps the spies out of every other scenario.
( stage(){ local d="$FAKE_STATE/stage/${1//\//-}"; mkdir -p "$d"; print -r -- $# > "$d/argc"; print -r -- "$2" > "$d/timeout"
           print -r -- "$3" > "$d/brief"; print -r -- "$4" > "$d/role"; STAGE_OK=1; STAGE_IDLEKILL=0; return 0; }
  review(){ print -r -- "$1" > "$FAKE_STATE/reviewed"; }
  item NOPR feat/nopr "$T/briefs/nopr.md" ) >> "$LOG" 2>&1
show
S24=$FAKE_STATE/stage/NOPR-PR
check "the branch was resumed (CONTINUE stage), not rebuilt" eval '[ -d "$FAKE_STATE/stage/NOPR-CONTINUE" ] && [ ! -d "$FAKE_STATE/stage/NOPR" ]'
check "the PR stage ran"                         [ -d "$S24" ]
check "the PR stage got 4 arguments"             [ "$(cat "$S24/argc" 2>/dev/null)" = 4 ]
check "timeout is exactly LANE_BUILD_TIMEOUT ($LANE_BUILD_TIMEOUT)" [ "$(cat "$S24/timeout" 2>/dev/null)" = "$LANE_BUILD_TIMEOUT" ]
check "brief starts with the branch and names the brief file" eval 'grep -q "^Branch feat/nopr exists on origin" "$S24/brief" && grep -qF "$T/briefs/nopr.md" "$S24/brief"'
check "brief carries the full gh pr create line"  grep -qF "gh pr create -R $LANE_GH_REPO --base $LANE_BASE --head feat/nopr with a full description" "$S24/brief"
check "role is build"                            [ "$(cat "$S24/role" 2>/dev/null)" = build ]
check "review ran on the branch afterwards"      [ "$(cat "$FAKE_STATE/reviewed" 2>/dev/null)" = feat/nopr ]

scenario "25. the appended headless rules make the run start from origin/<base>, not the checkout"
hb=$(lane_brief claude "Build the thing on feat/z.")
check "headless brief carries: git fetch origin && git checkout -B <branch> origin/<base>" eval '[[ "$hb" == *"git fetch origin && git checkout -B <branch> origin/<base>"* ]]'
check "headless brief carries the --detach origin/<base> form for verification-only work" eval '[[ "$hb" == *"git checkout --detach origin/<base>"* ]]'
hb_has(){ print -r -- "$hb" | grep -qF -- "$1"; }
check "the -B form is only for a branch that exists neither locally nor on origin" hb_has "exists neither locally nor on origin"
check "a branch that exists locally OR on origin gets a plain fetch + checkout" eval 'hb_has "exists locally OR on origin" && hb_has "\`git fetch origin && git checkout <branch>\`"'
check "headless brief keeps an interrupted run's commits and edits (RETRIES clause)" eval 'hb_has "work: KEEP THEM" && hb_has "\`checkout -B\` an existing branch, stash, or start over"'
check "headless brief never resets a branch onto itself (checkout -B <branch> origin/<branch>)" eval '! hb_has "checkout -B <branch> origin/<branch>"'

scenario "26. the rules' command for an EXISTING branch keeps unpushed commits (clean, untracked dirt, diverged, local-only)"
# The command is lifted from the rules file, so wording that resets the branch fails here: on a throwaway repo
# `git checkout -B <branch> origin/<branch>` silently dropped the unpushed commit in the clean, untracked and diverged
# cases. That is the idle-kill → CONTINUE path, where committed-but-unpushed work sits.
rules=$(tr -s '\n ' '  ' < "$LANE_CLAUDE_RULES")
cmd=$(print -r -- "$rules" | sed -n 's/.*(a CONTINUE\/FIX\/SYNC stage[^`]*`\([^`]*\)`.*/\1/p')
merges=0; print -r -- "$rules" | grep -qF 'git merge origin/<branch>' && merges=1
print -r -- "existing-branch command from the rules: ${cmd:-<none found>} (then merge origin/<branch>: $merges)" >> "$LOG"
keep_case(){ # CASE — push feat/keep-CASE, commit once more WITHOUT pushing, dirty or diverge per CASE, apply the rule
  local c=$1 d=$T/keep-$1 b=feat/keep-$1 kept
  git clone -q -b main "$T/origin.git" "$d" && git -C "$d" checkout -qb "$b" || return 1
  [ "$c" = local-only ] || git -C "$d" push -q origin "$b"
  print unpushed > "$d/unpushed.txt"; git -C "$d" add unpushed.txt; git -C "$d" commit -qm "unpushed work ($c)"
  kept=$(git -C "$d" rev-parse HEAD)
  case $c in
    untracked) print scratch > "$d/untracked.txt" ;;
    diverged)  git clone -q -b "$b" "$T/origin.git" "$d-other" && print other > "$d-other/other.txt" \
                 && git -C "$d-other" add other.txt && git -C "$d-other" commit -qm "pushed from elsewhere" \
                 && git -C "$d-other" push -q origin "$b" || return 1 ;;
  esac
  ( cd "$d" && eval "${cmd//"<branch>"/$b}" ) >> "$LOG" 2>&1
  if (( merges )) && git -C "$d" rev-parse -q --verify "refs/remotes/origin/$b" >/dev/null; then
    git -C "$d" merge -q --no-edit "origin/$b" >> "$LOG" 2>&1
  fi
  [ "$(git -C "$d" branch --show-current)" = "$b" ] && git -C "$d" merge-base --is-ancestor "$kept" HEAD; }
check "found the rules' command for an existing branch"          [ -n "$cmd" ]
check "clean tree: the unpushed commit survives"                 keep_case clean
check "untracked-only dirt: the unpushed commit survives"        keep_case untracked
check "origin moved (diverged): the unpushed commit survives"    keep_case diverged
check "local-only branch, never pushed: the commit survives"     keep_case local-only
show

# ── The deciding pass waits for GitHub (Marty, 31 Oct 2026). Below, a claude run is the deciding pass and an agy run a fix stage.
head_is(){ print -r -- "$1" > "$FAKE_STATE/head"; print 3 > "$FAKE_STATE/comments"; }
ci(){ print -rl -- "${@:2}" > "$FAKE_STATE/ci-$1"; }   # SHA STATE... — that commit's required check, read by read
decide(){ { decide_review 42 feat/x 3 1; } >> "$LOG" 2>&1; show; }
reviews(){ calls claude.calls '^run'; }
fixes(){ calls agy.calls '^run'; }
reads(){ calls gh.calls "commits/$1/check-runs?check_name"; }
brief_has(){ grep -qF -- "$2" "$FAKE_STATE/$1"; }
line_of(){ grep -nF -- "$1" "$LOG" | head -1 | cut -d: -f1; }

scenario "27. GitHub green on the head → the deciding pass runs, and its brief says so"
head_is aaa1
decide
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "one deciding pass, no fix stage"          [ "$(reviews):$(fixes)" = 1:0 ]
check "the required check was read on that exact commit" grep -qF 'commits/aaa1/check-runs?check_name=Run%20BeanPool%20Test-All%20Pipeline&filter=latest' "$FAKE_STATE/gh.calls"
check "the brief says GitHub is green on that head" brief_has claude.prompt-1 "\"Run BeanPool Test-All Pipeline\" is GREEN on this PR's head aaa1"
check "the deciding brief itself is still there" brief_has claude.prompt-1 "DECIDING pass"
check "decide lock released"                     [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "28. red → no review, one fix stage on the build backend, then the review on the pushed head once it is green"
head_is aaa1; ci aaa1 failure; print failure > "$FAKE_STATE/run-aaa1"; ci aaa2 pending success; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "one fix stage, one deciding pass"         [ "$(fixes):$(reviews)" = 1:1 ]
check "the fix stage ran before the review"      [ "$(line_of 'FIX-CI-feat/x-1 started')" -lt "$(line_of 'CCR-feat/x-3 started')" ]
check "a build stage: agy, build role, build timeout" logged "FIX-CI-feat/x-1 started (agy role build timeout 60m"
check "the fix brief names the failed check and its log command" brief_has agy.prompt-1 '- Test-All shard server-3: gh run view --job 31 -R example/fake --log-failed'
check "... and the timed-out one"                brief_has agy.prompt-1 '- Test-All shard vitest-pwa-1: gh run view --job 32 -R example/fake --log-failed'
check "... and not the passed or running ones"   eval '! brief_has agy.prompt-1 "shard checks" && ! brief_has agy.prompt-1 "shard server-1"'
check "... a check that is no Actions job gets a command that reads it" brief_has agy.prompt-1 '- Cloudflare Pages: gh api repos/example/fake/check-runs/41 --jq .output'
check "... and so does one with no URL, which costs the others nothing" brief_has agy.prompt-1 '- Some other app: gh api repos/example/fake/check-runs/42 --jq .output'
check "the fix brief names the red head"         brief_has agy.prompt-1 "is RED on the head aaa1"
check "the review brief names the pushed head, not the red one" eval 'brief_has claude.prompt-1 "head aaa2" && ! brief_has claude.prompt-1 "aaa1"'

scenario "29. a headless Claude build backend with an AGY deciding backend: the pass is on agy, and it is a Claude-built lane, so it runs beside GitHub"
LANE_BUILD_BACKEND=claude LANE_DECIDE_BACKEND=agy LANE_DECIDE_MODEL=gemini-decide
LANE_WT=$T/repo/.claude/worktrees/lane-mix; mkdir -p "$LANE_WT"
head_is aaa1; ci aaa1 pending failure; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=0: red"                             [ "$CLEAN" = 0 ]
check "the deciding pass ran on agy, and claude ran no fix stage" [ "$(reviews):$(fixes)" = 0:1 ]
check "the pass started before the wait for GitHub" [ "$(line_of 'CCR-feat/x-3 started')" -lt "$(line_of 'waiting for GitHub on #42')" ]
check "the agy deciding brief makes no claim about CI" eval 'brief_has agy.prompt-1 "may still be running" && ! brief_has agy.prompt-1 "GREEN"'

scenario "30. director deciding backend: 'ready' only once green; a held PR never reads as ready"
LANE_DECIDE_BACKEND=director
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
decide
check "ready after the fix made it green"        logged "PR #42 ready for the in-session deciding review"
check "the director stage still ran no review"   [ "$CLEAN:$(reviews)" = 0:0 ]
n=$(( $(fixes) ))
check "one fix stage"                            [ "$n" = 1 ]
: > "$LOG"; head_is bbb1; ci bbb1 cancelled
decide
check "cancelled: not ready, left for the director" eval 'not_logged "ready for the in-session" && logged "LEFT FOR THE DIRECTOR"'
: > "$LOG"; rm -f "$FAKE_STATE/agy.calls" "$FAKE_STATE/agy.runs"
LANE_BUILD_BACKEND=claude LANE_WT=$T/repo/.claude/worktrees/lane-mix; mkdir -p "$LANE_WT"
head_is ccc1; ci ccc1 failure; print ccc2 > "$FAKE_STATE/pushes"
decide
check "a Claude-built lane decided in session keeps the old order: no run beside GitHub, 'ready' only once green" eval 'logged "PR #42 ready for the in-session deciding review" && logged "#42 is green on ccc2"'
check "... and its fix stage is the claude run"  brief_has claude.prompt-1 "STAGE FIX-CI"

scenario "31. still red after both fix stages → stops, no review, PR left for the director"
head_is aaa1; ci aaa1 failure; ci aaa2 failure; ci aaa3 failure; print -l aaa2 aaa3 aaa4 > "$FAKE_STATE/pushes"
decide
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "exactly two fix stages, no review"        [ "$(fixes):$(reviews)" = 2:0 ]
check "a clear log line"                         logged "⚠ PR #42 LEFT FOR THE DIRECTOR, no deciding pass: still red on aaa3 after 2 fix stage(s)"
check "the deciding slot was never taken"        [ ! -e "$FAKE_STATE/claude.calls" ]

scenario "32. a fix stage that pushes nothing → the same red is not sent to a second stage"
head_is aaa1; ci aaa1 failure
decide
check "CLEAN=0, one fix stage, no review"        [ "$CLEAN:$(fixes):$(reviews)" = 0:1:0 ]
check "says so"                                  logged "LEFT FOR THE DIRECTOR, no deciding pass: fix stage 1 pushed nothing"

scenario "33. a fix stage in a quota wait waits like any stage, and counts once"
FAKE_AGY_MODE=quota_once
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "waited for agy"                           logged "waiting for agy (quota reset"
check "the fix stage ran twice, as one fix"      eval '[ "$(fixes)" = 2 ] && logged "fix stage 1 of 2" && not_logged "fix stage 2 of 2"'

scenario "34. pending past the limit → no review, no fix stage, left for the director"
LANE_GREEN_TRIES=3
head_is aaa1; ci aaa1 pending
decide
check "CLEAN=0, no stage ran"                    [ "$CLEAN:$(fixes):$(reviews)" = 0:0:0 ]
check "polled up to the limit and stopped"       [ "$(reads aaa1)" = 3 ]
check "says what it waited for"                  logged 'LEFT FOR THE DIRECTOR, no deciding pass: "Run BeanPool Test-All Pipeline" still pending on aaa1 after 3 polls'
check "the wait shows in the log"                logged "waiting for GitHub on #42, head aaa1: pending (poll 1 of 3)"
check "the defaults are queue-gates.sh's: 70 polls, 15 with no run, 60 s" eval 'grep -q "LANE_GREEN_TRIES:=70}" "$LIB" && grep -q "LANE_GREEN_NONE_TRIES:=15}" "$LIB" && grep -q "LANE_GREEN_SECS:=60}" "$LIB" && grep -q "LANE_GREEN_FIXES:=2}" "$LIB"'

scenario "35. pending, then green → the review runs, and the wait never held the deciding slot"
head_is aaa1; ci aaa1 pending pending success
decide
check "CLEAN=1, one review"                      [ "$CLEAN:$(reviews)" = 1:1 ]
check "read the head three times"                [ "$(reads aaa1)" = 3 ]
check "no CI read happened inside the slot"      [ ! -e "$FAKE_STATE/ci-read-in-the-slot" ]

scenario "36. shards running, required check not created yet (needs: shard) → still a wait, not 'no run'"
LANE_GREEN_NONE_TRIES=2
head_is aaa1; ci aaa1 none none none none success; print in_progress > "$FAKE_STATE/run-aaa1"
decide
check "CLEAN=1, one review, past the no-run limit" [ "$CLEAN:$(reviews):$(reads aaa1)" = 1:1:5 ]
check "not held"                                 not_logged "LEFT FOR THE DIRECTOR"

scenario "37. cancelled → no review and no fix stage: before the required check existed, and the way a real one reads (if: always())"
head_is aaa1; ci aaa1 cancelled
decide
check "CLEAN=0, no stage ran, one read"          [ "$CLEAN:$(fixes):$(reviews):$(reads aaa1)" = 0:0:0:1 ]
check "says so"                                  logged "LEFT FOR THE DIRECTOR, no deciding pass: the run on aaa1 was cancelled"
head_is bbb1; ci bbb1 none; print cancelled > "$FAKE_STATE/run-bbb1"
{ decide_review 42 feat/x 3 1; } >> "$LOG" 2>&1
check "no required check, run cancelled: same"   eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "the run on bbb1 was cancelled"'
: > "$LOG"; head_is ccc1; ci ccc1 failure; print cancelled > "$FAKE_STATE/run-ccc1"
decide
check "required check failed, run cancelled → cancelled, no fix stage" eval '[ "$CLEAN:$(fixes):$(reviews):$(reads ccc1)" = 0:0:0:1 ] && logged "the run on ccc1 was cancelled"'
: > "$LOG"; head_is ddd1; ci ddd1 failure; print -l in_progress cancelled > "$FAKE_STATE/run-ddd1"
decide
check "... and with that run still finishing: a wait, then cancelled, no fix stage" eval '[ "$CLEAN:$(fixes):$(reviews):$(reads ddd1)" = 0:0:0:2 ] && logged "the run on ddd1 was cancelled"'
: > "$LOG"; head_is eee1; ci eee1 failure; print -l in_progress failure > "$FAKE_STATE/run-eee1"; print eee2 > "$FAKE_STATE/pushes"
decide
check "a real red waits for its run too, then gets its fix stage" eval '[ "$CLEAN:$(fixes):$(reviews):$(reads eee1)" = 1:1:1:2 ]'

scenario "37b. a second run on the head (a reopened PR, a workflow_dispatch; a re-run stays one row): the newest run is the one that counts"
head_is aaa1; ci aaa1 failure failure success; print in_progress,failure > "$FAKE_STATE/run-aaa1"
decide
check "an earlier red under a run still going is a wait: no fix stage, then the review" [ "$CLEAN:$(fixes):$(reviews):$(reads aaa1)" = 1:0:1:3 ]
: > "$LOG"; head_is bbb1; ci bbb1 failure; print failure,success > "$FAKE_STATE/run-bbb1"; print bbb2 > "$FAKE_STATE/pushes"
decide
check "the newest run failing is still red: its fix stage" eval '[ "$CLEAN" = 1 ] && logged "#42 is red on bbb1"'
: > "$LOG"; head_is ccc1; ci ccc1 failure; print success,failure > "$FAKE_STATE/run-ccc1"; print ccc2 > "$FAKE_STATE/pushes"
decide
check "a finished run still never overrules the required check: red, its fix stage" eval '[ "$CLEAN" = 1 ] && logged "#42 is red on ccc1"'

scenario "37c. just after gh pr ready, the newest run is the draft's fast run (ci.yml titles it \"Draft check: ...\"): its red is not the full run's"
head_is aaa1; ci aaa1 none none success; print -l draft-failure in_progress,draft-failure > "$FAKE_STATE/run-aaa1"
decide
check "no full run yet is a wait, then the full run's green: no fix stage, one review" [ "$CLEAN:$(fixes):$(reviews):$(reads aaa1)" = 1:0:1:3 ]
check "the draft's red was never read as red"    not_logged "is red on aaa1"
: > "$LOG"; head_is bbb1; ci bbb1 none none failure; print -l draft-success in_progress,draft-success failure,draft-success > "$FAKE_STATE/run-bbb1"; print bbb2 > "$FAKE_STATE/pushes"
decide
check "nor its green as green: the full run's red gets its fix stage" eval '[ "$CLEAN" = 1 ] && logged "#42 is red on bbb1"'

scenario "38. no run at all on a code PR → no review after the no-run limit"
head_is aaa1; ci aaa1 none
decide
check "CLEAN=0, no stage ran"                    [ "$CLEAN:$(fixes):$(reviews)" = 0:0:0 ]
check "stopped at the no-run limit"              eval '[ "$(reads aaa1)" = 3 ] && logged "no run started on aaa1 after 3 polls"'
: > "$LOG"; head_is bbb1; ci bbb1 none; print -l README.md src/a.ts > "$FAKE_STATE/files"
decide
check "Markdown plus code still needs a run"     eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "no run started on bbb1"'

scenario "38b. a PR that conflicts with main gets no run → held at once, not after the no-run limit (#3201 sat 15 polls)"
LANE_GREEN_NONE_TRIES=15
head_is aaa1; ci aaa1 none; print CONFLICTING > "$FAKE_STATE/mergeable"
decide
check "CLEAN=0, no stage ran"                    [ "$CLEAN:$(fixes):$(reviews)" = 0:0:0 ]
check "one read of the head, then held"          [ "$(reads aaa1)" = 1 ]
check "says why"                                 logged "LEFT FOR THE DIRECTOR, no deciding pass: it conflicts with main, so GitHub starts no run on aaa1 until the branch is synced"
: > "$LOG"; head_is bbb1; ci bbb1 none none success; print UNKNOWN > "$FAKE_STATE/mergeable"
decide
check "UNKNOWN (GitHub still working it out after a push) is not a conflict: the wait goes on" eval '[ "$CLEAN:$(reviews):$(reads bbb1)" = 1:1:3 ] && not_logged "conflicts with"'
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"; head_is ccc1; ci ccc1 pending success; print CONFLICTING > "$FAKE_STATE/mergeable"
decide
check "a run already going is waited for: only 'no run' asks"  eval '[ "$CLEAN:$(reviews):$(reads ccc1)" = 1:1:2 ] && not_logged "conflicts with"'

scenario "39. a finished run with no required check never reads as green; GitHub silent is not 'no run'"
LANE_GREEN_TRIES=2
head_is aaa1; ci aaa1 none; print success > "$FAKE_STATE/run-aaa1"
decide
check "CLEAN=0, no review"                       [ "$CLEAN:$(reviews)" = 0:0 ]
: > "$LOG"; FAKE_GH_RUNS_DOWN=1; head_is bbb1; ci bbb1 none
decide
check "the run list does not answer → held, once" eval '[ "$CLEAN:$(reviews):$(reads bbb1)" = 0:0:1 ] && logged "GitHub did not answer about bbb1"'
: > "$LOG"; head_is ddd1; ci ddd1 failure
decide
check "... on a red too: held, no fix stage"     eval '[ "$CLEAN:$(fixes):$(reviews)" = 0:0:0 ] && logged "GitHub did not answer about ddd1"'
unset FAKE_GH_RUNS_DOWN
: > "$LOG"; FAKE_GH_DOWN=1; head_is ccc1
decide
check "the check does not answer → held"         eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "GitHub did not answer about ccc1"'
unset FAKE_GH_DOWN
: > "$LOG"; : > "$FAKE_STATE/head"
decide
check "the head does not answer → held"          eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "GitHub did not give its head commit"'

scenario "40. a PR of only .md files gets no run → straight to review; guide pages do get one, so they wait"
head_is aaa1; ci aaa1 none; print -l README.md docs/notes.md > "$FAKE_STATE/files"
decide
check "CLEAN=1, one review, one read"            [ "$CLEAN:$(reviews):$(reads aaa1)" = 1:1:1 ]
check "the brief says no run, and does not claim green" eval 'brief_has claude.prompt-1 "changes only .md files" && ! brief_has claude.prompt-1 "GREEN"'
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"; LANE_GREEN_NONE_TRIES=5
head_is bbb1; ci bbb1 none none success; print -l README.md packages/beanpool-guide/content/x.md > "$FAKE_STATE/files"
decide
check "guide pages: waited for the run"          eval '[ "$CLEAN:$(reviews):$(reads bbb1)" = 1:1:3 ] && brief_has claude.prompt-1 "is GREEN"'

scenario "41. a new head after the wait is judged on the new head"
head_is aaa1; ci aaa1 success+push; ci aaa2 pending success; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=1, one review"                      [ "$CLEAN:$(reviews)" = 1:1 ]
check "reviewed as green on the new head, not the old" eval 'brief_has claude.prompt-1 "head aaa2" && ! brief_has claude.prompt-1 "aaa1"'
check "waited for the new head's own run"        [ "$(reads aaa2)" = 2 ]
check "said so"                                  logged "#42 has a new head aaa2"
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"
head_is bbb1; ci bbb1 cancelled+push; print bbb2 > "$FAKE_STATE/pushes"
decide
check "a run cancelled by the next push is not a hold" eval '[ "$CLEAN:$(reviews)" = 1:1 ] && not_logged "LEFT FOR THE DIRECTOR"'
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"
head_is ccc1; ci ccc1 failure+push; print ccc2 > "$FAKE_STATE/pushes"
decide
check "red on a head already replaced costs no fix stage" [ "$CLEAN:$(fixes):$(reviews)" = 1:0:1 ]
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"
head_is eee1; ci eee1 failure+push; print cancelled > "$FAKE_STATE/run-eee1"; print eee2 > "$FAKE_STATE/pushes"
decide
check "a superseded run as it really reads (check failed, run cancelled): no hold, no fix" eval '[ "$CLEAN:$(fixes):$(reviews)" = 1:0:1 ] && not_logged "LEFT FOR THE DIRECTOR"'
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs"
LANE_GREEN_TRIES=2; head_is ddd1; ci ddd1 pending pending+push; ci ddd2 pending pending success; print ddd2 > "$FAKE_STATE/pushes"; LANE_GREEN_TRIES=3
decide
check "the poll limit starts again on a new head" [ "$CLEAN:$(reviews):$(reads ddd2)" = 1:1:3 ]

scenario "42. a push while the lane queued for the deciding slot → slot released, the new head goes through the wait"
head_is aaa1; print aaa2 > "$FAKE_STATE/probe-push"; ci aaa2 failure; print aaa3 > "$FAKE_STATE/pushes"
decide
check "CLEAN=1, one fix stage, one review"       [ "$CLEAN:$(fixes):$(reviews)" = 1:1:1 ]
check "the red head was never reviewed"          eval '! brief_has claude.prompt-1 "aaa2" && brief_has claude.prompt-1 "head aaa3"'
check "logged it"                                logged "#42 moved past aaa1 while it queued for the slot"
check "no CI read happened inside the slot"      [ ! -e "$FAKE_STATE/ci-read-in-the-slot" ]
check "decide lock released"                     [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "43. the verdict reading is unchanged after a fix: new defects are NOT clean, the comment count still decides"
FAKE_REVIEW_POSTS=2
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=0, nothing merged"                  eval '[ "$CLEAN" = 0 ] && [ ! -e "$FAKE_STATE/merges" ]'
check "said why"                                 logged "deciding pass found new defects"

scenario "44. land reads the required check on the head, not the first shard"
FAKE_GH_PR=42 LANE_MERGE=1
head_is aaa1; ci aaa1 failure
{ land 42; } >> "$LOG" 2>&1
check "a red required check → left open, no merge" eval 'logged "PR #42 CI=FAILURE — left open" && [ ! -e "$FAKE_STATE/merges" ]'
: > "$LOG"; head_is ddd1; ci ddd1 failure; print cancelled > "$FAKE_STATE/run-ddd1"
{ land 42; } >> "$LOG" 2>&1
check "a cancelled run reads CANCELLED, not FAILURE: left open, no merge" eval 'logged "PR #42 CI=CANCELLED — left open" && [ ! -e "$FAKE_STATE/merges" ]'
: > "$LOG"; head_is bbb1; ci bbb1 none pending success; print in_progress > "$FAKE_STATE/run-bbb1"
{ land 42 hold; } >> "$LOG" 2>&1
LANE_MERGE=0
show
check "shards running is a wait, not a reason to sync" eval 'not_logged "syncing with" && logged "HELD for the maintainer"'
: > "$LOG"; rm -f "$FAKE_STATE/agy.calls" "$FAKE_STATE/agy.runs"; head_is ccc1; ci ccc1 none
{ land 42 hold; } >> "$LOG" 2>&1
check "no run at all still syncs, then the gate holds the sync's review" eval 'logged "syncing with main" && logged "LEFT FOR THE DIRECTOR" && logged "leaving it open"'

scenario "45. watch.sh wakes on a PR left for the director; a lane waiting for GitHub is not stuck on quota"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "⚠ PR #42 LEFT FOR THE DIRECTOR, no deciding pass: still red on aaa3 after 2 fix stage(s)"' > "$T/run-selftestgate.sh"
print -l '#!/bin/zsh' 'sleep 600' > "$T/run-selftestother.sh"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "waiting for GitHub on #43, head aaa1: pending (poll 1 of 70)"' 'sleep 600' > "$T/run-selftestwait.sh"
# The lane logs the hold and exits at once, as a run script does, while another lane keeps running.
zsh "${HERE:h}/start.sh" "$T/run-selftestother.sh" > /dev/null 2>&1 &
zsh "${HERE:h}/start.sh" "$T/run-selftestgate.sh" > /dev/null 2>&1 &
sleep 2
LANE_WATCH_SECS=1 zsh "${HERE:h}/watch.sh" >> "$LOG" 2>&1 &
w4=$!
for i in {1..5}; do kill -0 $w4 2>/dev/null || break; sleep 1; done
{ zsh "${HERE:h}/stop.sh" selftestother; } >> "$LOG" 2>&1
for i in {1..5}; do kill -0 $w4 2>/dev/null || break; sleep 1; done
zsh "${HERE:h}/start.sh" "$T/run-selftestwait.sh" > /dev/null 2>&1 &
sleep 2
touch -t 202001010000 "$LANE_STATE/log-selftestwait.txt"
LANE_WATCH_SECS=1 zsh "${HERE:h}/watch.sh" > "$T/watch3.out" 2>&1 &
w3=$!
sleep 3
{ zsh "${HERE:h}/stop.sh" selftestwait; } >> "$LOG" 2>&1
for i in {1..20}; do kill -0 $w3 2>/dev/null || break; sleep 1; done
cat "$T/watch3.out" >> "$LOG"
show
check "woke on the held PR"                      logged "NOT REVIEWED on lane selftestgate"
check "a long wait for GitHub is not reported as a quota stall" eval '! grep -q "STUCK ON QUOTA" "$T/watch3.out" && grep -q "ALL LANES STOPPED" "$T/watch3.out"'
wait 2>/dev/null

scenario "46. watch.sh wakes on a lane's last line while another lane keeps running, once; a hold just above that line keeps its own headline"
done_line='log "LANE $LANE_NAME DONE (clean=$CLEAN pr=$PR) — HELD for the director"'
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'CLEAN=0 PR=42' "$done_line" > "$T/run-selftestdone.sh"
# As a real lane ends after a hold: ci_hold's line and the run script's last line land in the same second.
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "⚠ PR #44 LEFT FOR THE DIRECTOR, no deciding pass: the run on aaa1 was cancelled"' 'CLEAN=0 PR=44' "$done_line" > "$T/run-selftestleft.sh"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'CLEAN=0 PR=' "$done_line" > "$T/run-selftestnopr.sh"
# A run script's own last line may leave a field out; a field that is not there must not read as the line's timestamp.
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "LANE $LANE_NAME DONE (clean=1 merged=0) — HELD for the director"' > "$T/run-selftestnofield.sh"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'log "LANE $LANE_NAME REVIEW DONE — HELD for the director"' > "$T/run-selftestbare.sh"
print -l '#!/bin/zsh' 'sleep 600' > "$T/run-selftestother.sh"
watch_now(){ # OUT — starts a watcher; WOKE=1 if it exits within 5 s. One still asleep is stopped, or it would take the next lane's event.
  LANE_WATCH_SECS=1 zsh "${HERE:h}/watch.sh" > "$1" 2>&1 &
  local w=$! i
  WOKE=1
  for i in {1..5}; do kill -0 $w 2>/dev/null || return 0; sleep 1; done
  WOKE=0; kill $w 2>/dev/null; wait $w 2>/dev/null; }
zsh "${HERE:h}/start.sh" "$T/run-selftestother.sh" > /dev/null 2>&1 &
sleep 1
zsh "${HERE:h}/start.sh" "$T/run-selftestdone.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-done.out"; woke_done=$WOKE
watch_now "$T/w-done2.out"; woke_done2=$WOKE
zsh "${HERE:h}/start.sh" "$T/run-selftestleft.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-left.out"; woke_left=$WOKE
watch_now "$T/w-left2.out"; woke_left2=$WOKE
zsh "${HERE:h}/start.sh" "$T/run-selftestnopr.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-nopr.out"; woke_nopr=$WOKE
zsh "${HERE:h}/start.sh" "$T/run-selftestnofield.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-nofield.out"; woke_nofield=$WOKE
zsh "${HERE:h}/start.sh" "$T/run-selftestbare.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-bare.out"; woke_bare=$WOKE
{ zsh "${HERE:h}/stop.sh" selftestother; } >> "$LOG" 2>&1
wait 2>/dev/null
for o in done done2 left left2 nopr nofield bare; do print -r -- "--- w-$o.out"; cat "$T/w-$o.out"; done >> "$LOG"
show
check "woke while the other lane still ran"      [ "$woke_done" = 1 ]
check "printed the lane, clean and the PR"       grep -qF "LANE DONE on lane selftestdone" "$T/w-done.out"
check "... clean=0 and PR #42"                   grep -qE "selftestdone at [0-9:]+ — clean=0, PR #42, held for the director" "$T/w-done.out"
check "a restarted watcher stays asleep: once stops the repeat" [ "$woke_done2" = 0 ]
check "the hold above the last line wakes it, once" [ "$woke_left:$woke_left2" = 1:0 ]
check "the hold keeps its own headline"          grep -qF "NOT REVIEWED on lane selftestleft" "$T/w-left.out"
check "... and the same wake says the lane finished" grep -qE "selftestleft at [0-9:]+ — clean=0, PR #44, held for the director" "$T/w-left.out"
check "a lane that ended with no PR wakes it too, and says so" eval '[ "$woke_nopr" = 1 ] && grep -qE "selftestnopr at [0-9:]+ — clean=0, no PR, held for the director" "$T/w-nopr.out"'
check "a last line with no pr= says no PR, not its timestamp" eval '[ "$woke_nofield" = 1 ] && grep -qE "selftestnofield at [0-9:]+ — clean=1, no PR, held for the director" "$T/w-nofield.out"'
check "a last line with neither field says so, and any DONE line wakes it" eval '[ "$woke_bare" = 1 ] && grep -qE "selftestbare at [0-9:]+ — clean=\?, no PR, held for the director" "$T/w-bare.out"'
check "watch.sh printed no shell errors"        eval '! grep -qE "bad option|bad pattern|command not found|parse error|read-only" "$T"/w-*.out'

scenario "47. the AGY rules in the repo carry the pre-flight and the heavy-test wait, and send no stage to the full suite"
ab=$(lane_brief agy "Build the thing on feat/z.")
ab_has(){ print -r -- "$ab" | grep -qF -- "$1"; }
check "AGY brief carries PRE-FLIGHT"             ab_has "PRE-FLIGHT (Marty, 1 Nov)"
check "AGY brief carries the heavy-test wait"    ab_has 'while [ -d /Users/marty/.cache/heavy-test.lock ]; do sleep 30; done'
check "no stage is told to run the full suite"   eval '! ab_has "test-all.sh LAST" && ab_has "Do NOT run scripts/test-all.sh"'

# Below, an agy run is an early pass or a FIX stage on an AGY-built lane. On a Claude-built lane a claude run is the deciding pass, and an agy run must not happen.
opus(){ LANE_BUILD_BACKEND=claude LANE_WT=$T/repo/.claude/worktrees/lane-opus; mkdir -p "$LANE_WT"; }
again(){ : > "$LOG"; rm -f "$FAKE_STATE"/claude.calls "$FAKE_STATE"/claude.runs "$FAKE_STATE"/claude.probes "$FAKE_STATE"/agy.calls "$FAKE_STATE"/agy.runs "$FAKE_STATE"/ci-read-in-the-slot; }
holds(){ grep -c "LEFT FOR THE DIRECTOR" "$LOG"; }
held(){ logged "LEFT FOR THE DIRECTOR, review and CI back: verdict $1"; }

scenario "48. a Claude-built lane: no early pass, no Flash and no FIX stage; the deciding pass is the only review"
opus
FAKE_GH_PR=42 FAKE_EARLY_POSTS=3; print 5 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "one deciding pass, and nothing on agy"    [ "$(fixes):$(reviews)" = 0:1 ]
check "no early pass, no FIX stage, no second pass" eval 'not_logged "CCR-feat/x-1" && not_logged "FIX-feat/x" && not_logged "CCR-feat/x-2"'
check "the gate's count starts from what was there" logged "#42 comments before the deciding pass: 5"
check "the brief asks for no verdict on an early pass that did not run" eval '! brief_has claude.prompt-1 "WEIGH" && ! brief_has claude.prompt-1 "as REAL or NOT REAL"'
check "a -fix lane's pass still checks the earlier findings" brief_has claude.prompt-1 "verify earlier findings are genuinely fixed"
check "the lane's own deciding brief still follows" brief_has claude.prompt-1 "DECIDING pass — the code merges"
check "... and says GitHub CI is the full run, read with this library's pr-state.mjs on the lane's repo" eval 'brief_has claude.prompt-1 "GITHUB CI IS THE FULL RUN" && brief_has claude.prompt-1 "node $LANE_DIR/pr-state.mjs <PR> -R example/fake" && [ -f "$LANE_DIR/pr-state.mjs" ]'
check "... locally only the single file or suite that proves or disproves a finding" brief_has claude.prompt-1 "Locally run only the single test file or single suite that proves or disproves a finding"
check "... no whole-app re-run, and anything whole-app through tsc-slot.sh" eval 'brief_has claude.prompt-1 "do not re-run a whole-app tsc --noEmit" && brief_has claude.prompt-1 "$LANE_DIR/tsc-slot.sh <command>"'

scenario "49. a Claude-built lane: the pass starts while GitHub is pending and says so; the wait comes after it, outside the slot; the slot and the probe still hold"
opus
head_is aaa1; ci aaa1 pending pending success
decide
check "CLEAN=1, one review, no fix stage"        [ "$CLEAN:$(reviews):$(fixes)" = 1:1:0 ]
check "GitHub had not been read when the pass started" [ "$(cat "$FAKE_STATE/ci-reads-at-run-1")" = 0 ]
check "the lane read it three times after the pass" [ "$(reads aaa1)" = 3 ]
check "the wait shows in the log, after the pass" [ "$(line_of 'CCR-feat/x-3 exit')" -lt "$(line_of 'waiting for GitHub on #42, head aaa1: pending (poll 1 of 6)')" ]
check "no CI read happened inside the slot"      [ ! -e "$FAKE_STATE/ci-read-in-the-slot" ]
check "the model was probed first"               grep -q "probe 1 model=claude-opus-5-5" "$FAKE_STATE/claude.calls"
check "the brief says CI may still be running"   brief_has claude.prompt-1 "may still be running on it"
check "... do not wait, do not poll, do not claim" brief_has claude.prompt-1 "Do not wait for it, do not poll it, and do not claim CI passed"
check "... names the head, and asserts no green"  eval 'brief_has claude.prompt-1 "head aaa1" && ! brief_has claude.prompt-1 "GREEN"'
again; head_is bbb1
mkdir -p "$LANE_LOCK_DIR/decide.lock"; print $$ > "$LANE_LOCK_DIR/decide.lock/pid"
( sleep 2; rm -rf "$LANE_LOCK_DIR/decide.lock" ) &
{ decide_review 42 feat/x 3 1; } >> "$LOG" 2>&1
wait 2>/dev/null
check "a busy deciding slot is still waited for" eval 'logged "waiting for the decide lock" && [ "$CLEAN:$(reviews)" = 1:1 ]'
again; head_is ccc1; FAKE_CLAUDE_PROBE_FAILS=99
{ decide_review 42 feat/x 3 1; } >> "$LOG" 2>&1
unset FAKE_CLAUDE_PROBE_FAILS
check "a model that does not answer the probe is still not decided on" eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "left open for the maintainer"'
check "... and no CI read happened"              [ "$(reads ccc1)" = 0 ]

scenario "50. an AGY-built lane keeps both early passes and both FIX stages, and its deciding pass checks the fixes"
FAKE_GH_PR=42 FAKE_EARLY_POSTS=2; print 5 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "two passes and two FIX stages on agy, then one deciding pass" [ "$(fixes):$(reviews)" = 4:1 ]
check "in order"                                 eval '(( $(line_of "CCR-feat/x-1 started") < $(line_of "FIX-feat/x-1 started") && $(line_of "FIX-feat/x-1 started") < $(line_of "CCR-feat/x-2 started") && $(line_of "CCR-feat/x-2 started") < $(line_of "FIX-feat/x-2 started") && $(line_of "FIX-feat/x-2 started") < $(line_of "CCR-feat/x-3 started") ))'
check "the deciding brief checks the fixes"      brief_has claude.prompt-1 "verify earlier findings are genuinely fixed"
check "... and has nothing to weigh"             eval '! brief_has claude.prompt-1 "WEIGH"'
: > "$LOG"; rm -f "$FAKE_STATE/claude.calls" "$FAKE_STATE/claude.runs" "$FAKE_STATE/agy.calls" "$FAKE_STATE/agy.runs"
FAKE_EARLY_POSTS=; print 5 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
check "a first pass with no comments still ends the early passes" eval '[ "$CLEAN:$(fixes):$(reviews)" = 1:1:1 ] && not_logged "CCR-feat/x-2"'

scenario "51. a fix round goes CI first, at most 3 pushes for CI: the FIX, FIX-CI and CONTINUE briefs say so, with the two exceptions; both rule files keep their one-push rule"
one_push="At most 3 pushes for CI in this round, because each push cancels and restarts GitHub's run"
says_once(){ grep -qF -- "$one_push" "$1" && ! grep -qE "[Cc]ommit and push per|push per fix" "$1"; }
FAKE_GH_PR=42 FAKE_EARLY_POSTS=2; print 5 > "$FAKE_STATE/comments"
{ review feat/x; } >> "$LOG" 2>&1
check "the FIX brief"                            says_once "$FAKE_STATE/agy.prompt-2"
FAKE_EARLY_POSTS=; rm -f "$FAKE_STATE/agy.calls" "$FAKE_STATE/agy.runs"
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
{ decide_review 42 feat/x 3 1; } >> "$LOG" 2>&1
check "the FIX-CI brief"                         says_once "$FAKE_STATE/agy.prompt-1"
check "... and it still says what the review waits for" brief_has agy.prompt-1 "the review runs once that push is green"
( stage(){ print -r -- "$3" > "$FAKE_STATE/brief-$1"; STAGE_OK=1; STAGE_IDLEKILL=0; return 0; }
  review(){ :; }
  item NOPR feat/nopr "$T/briefs/nopr.md" "$T/briefs/nopr.md" ) >> "$LOG" 2>&1
check "the CONTINUE brief"                       says_once "$FAKE_STATE/brief-NOPR-CONTINUE"
check "the second brief's CONTINUE"              says_once "$FAKE_STATE/brief-NOPR-b"
check "a long first build may push early"        brief_has brief-NOPR-CONTINUE "first build may still push early"
check "a run about to end pushes what it has"    brief_has brief-NOPR-CONTINUE "a run about to end must push what it has"
check "the brief says it overrides the rules' one-push line" brief_has brief-NOPR-CONTINUE "this takes precedence over any one-push line in the rules below"
check "locally only the one file or suite; the whole-app checks go to GitHub" eval 'brief_has brief-NOPR-CONTINUE "Locally run only the ONE test file or ONE suite" && brief_has brief-NOPR-CONTINUE "GitHub CI runs them on the PR: a draft gets a fast check" && brief_has brief-NOPR-CONTINUE "that starts the full run"'
check "a draft PR when there is none, on the lane's repo and base" brief_has brief-NOPR-CONTINUE "open it as a DRAFT (gh pr create -R example/fake --draft --base main --head <branch>)"
check "the wait names this library's ci-wait.sh, and it is there to run" eval 'brief_has brief-NOPR-CONTINUE "$LANE_DIR/ci-wait.sh <PR>" && [ -x "$LANE_DIR/ci-wait.sh" ]'
check "... ALWAYS with the sha just pushed, \$(git rev-parse HEAD) left for the stage's shell (#3257 round 2)" eval 'brief_has brief-NOPR-CONTINUE "$LANE_DIR/ci-wait.sh <PR> \$(git rev-parse HEAD) (ALWAYS pass the sha you just pushed" && brief_has brief-NOPR-CONTINUE "push, and wait again with the new sha"'
check "... each call with the Bash tool's full 600000 ms timeout" brief_has brief-NOPR-CONTINUE "giving each call the Bash tool's full timeout of 600000 ms"
codes_told(){ # every exit code ci-wait.sh has is in the brief as "<code> = "
  local c; for c in $(grep -oE 'exit [0-9]+' "$LANE_DIR/ci-wait.sh" | sed 's/exit //' | sort -u); do brief_has brief-NOPR-CONTINUE "$c = " || return 1; done; }
check "... with every exit code ci-wait.sh has (#3257 round 3: 0 to 4)" eval 'codes_told && [ "$(grep -oE "exit [0-9]+" "$LANE_DIR/ci-wait.sh" | sort -u | wc -l | tr -d " ")" = 5 ]'
check "... 0 and 1"                               brief_has brief-NOPR-CONTINUE "0 = green; 1 = red, with the failing lines"
check "... 2 is bounded: two that say no run is coming end in a stop" brief_has brief-NOPR-CONTINUE "2 = pending, call it again, but two in a row that say no checks yet, or that the PR doesn't show your sha, mean no run is coming: stop and say so in the PR"
check "... and ci-wait.sh's PENDING lines use those words" eval 'grep -qF "(no checks yet: " "$LANE_DIR/ci-wait.sh" && grep -qF "PENDING: the PR doesn'"'"'t show " "$LANE_DIR/ci-wait.sh"'
check "... 3 is bounded"                          brief_has brief-NOPR-CONTINUE "3 = the head moved or the PR could not be read, call it again at most twice more, then stop and say so in the PR"
check "... 4: a conflict with the lane's base gets one merge-and-wait, in pr_conflicting's words, then a stop" eval 'brief_has brief-NOPR-CONTINUE "4 = CONFLICTING with main: no pull_request run starts until the branch is synced, so git fetch origin && git merge origin/main (fetch first: your copy of main is older than the conflict), push (one of the 3 pushes) and wait again with the new sha AT MOST ONCE; if it says 4 again, stop and say so in the PR" && grep -qF "no pull_request run starts until the branch is synced" "$LANE_DIR/ci-wait.sh"'
check "a whole-app check goes through this library's tsc-slot.sh, and it is there to run" eval 'brief_has brief-NOPR-CONTINUE "$LANE_DIR/tsc-slot.sh <command>" && [ -x "$LANE_DIR/tsc-slot.sh" ]'
check "green, or only reds not caused here: preflight, then ready; never ready on a red it caused" eval 'brief_has brief-NOPR-CONTINUE "run bash scripts/lanes/preflight.sh, then gh pr ready <PR> -R example/fake if it is a draft" && brief_has brief-NOPR-CONTINUE "Never mark it ready while a red you caused stands"'
check "a red it did not cause is named, not chased" brief_has brief-NOPR-CONTINUE "name it in the PR body as 'red not caused here'"
for r in "$LANE_AGY_RULES" "$LANE_CLAUDE_RULES"; do
  check "${r:t} sets the rule and its reason"    eval 'grep -qF "ONE PUSH PER FIX ROUND" "$r" && grep -qF "each push cancels and restarts" "$r"'
  check "${r:t} gives both exceptions"           eval 'grep -qF "first build may still push early" "$r" && grep -qF "a run about to end must push what it has" "$r"'
  check "${r:t} no longer says push every step without saying when" eval '! grep -qE "^- Push to origin after EVERY|\\. Push after each logical step\\.$" "$r"'
done
show

scenario "52. the control: the same PR on an AGY-built lane keeps both early passes, both FIX stages, and the wait before its deciding pass"
FAKE_GH_PR=42 FAKE_EARLY_POSTS=2; head_is aaa1; print 5 > "$FAKE_STATE/comments"; ci aaa1 pending pending success
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "two passes and two FIX stages on agy, then one deciding pass" [ "$(fixes):$(reviews)" = 4:1 ]
check "the deciding pass started only once GitHub was green" [ "$(cat "$FAKE_STATE/ci-reads-at-run-1")" = 3 ]
check "its brief says green on that head, and nothing about CI still running" eval 'brief_has claude.prompt-1 "is GREEN on this PR'"'"'s head aaa1" && ! brief_has claude.prompt-1 "may still be running"'
check "nothing is read after the pass"           [ "$(reads aaa1)" = 3 ]
again; FAKE_EARLY_POSTS=; head_is bbb1; ci bbb1 failure; print bbb2 > "$FAKE_STATE/pushes"
{ review feat/x; } >> "$LOG" 2>&1
check "a red still gets its FIX-CI stage before any deciding pass" eval '[ "$CLEAN" = 1 ] && [ "$(line_of "FIX-CI-feat/x-1 started")" -lt "$(line_of "CCR-feat/x-3 started")" ]'
check "... and the pass reads the pushed head"   eval 'brief_has claude.prompt-1 "head bbb2" && ! brief_has claude.prompt-1 "bbb1"'

scenario "53. a Claude-built lane: clean and green is CLEAN, about the head the pass read, and no hold"
opus
head_is aaa1
decide
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "the log says what was clean and green"    logged "#42 is clean and green on aaa1"
check "no hold line"                             [ "$(holds)" = 0 ]
check "the required check was read on that exact commit" grep -qF 'commits/aaa1/check-runs?check_name=' "$FAKE_STATE/gh.calls"

scenario "54. a Claude-built lane: clean and red holds, with no FIX-CI stage, and a red is not lost behind a clean verdict"
opus
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=0"                                  [ "$CLEAN" = 0 ]
check "one review, no fix stage, and the head stayed" eval '[ "$(reviews):$(fixes)" = 1:0 ] && [ "$(cat "$FAKE_STATE/head")" = aaa1 ] && not_logged "FIX-CI"'
check "one hold line, with the verdict and the red" eval '[ "$(holds)" = 1 ] && held "CLEAN; CI red on aaa1"'
check "it does not say the pass never ran"       not_logged "no deciding pass"

scenario "55. a Claude-built lane: NOT CLEAN and red make one hold line with both; NOT CLEAN and green holds too"
opus
FAKE_REVIEW_POSTS=2
head_is aaa1; ci aaa1 failure; print aaa2 > "$FAKE_STATE/pushes"
decide
check "CLEAN=0, one review, no fix stage"        [ "$CLEAN:$(reviews):$(fixes)" = 0:1:0 ]
check "exactly one hold line"                    [ "$(holds)" = 1 ]
check "it carries both results"                  held "NOT CLEAN (2 new comment(s)); CI red on aaa1"
again; head_is bbb1
decide
check "NOT CLEAN and green: held, with both"     eval '[ "$CLEAN" = 0 ] && [ "$(holds)" = 1 ] && held "NOT CLEAN (2 new comment(s)); CI green on bbb1"'
again; head_is ccc1; ci ccc1 pending pending failure
decide
check "the verdict waits for GitHub: a finding does not go back before the red it sits beside" eval '[ "$(reads ccc1)" = 3 ] && [ "$(holds)" = 1 ] && held "NOT CLEAN (2 new comment(s)); CI red on ccc1"'
again; FAKE_REVIEW_POSTS=1 FAKE_GH_PR=42; head_is ddd1
{ review feat/x; } >> "$LOG" 2>&1
check "review() allows no new comment: one finding is NOT CLEAN" eval '[ "$CLEAN" = 0 ] && held "NOT CLEAN (1 new comment(s)); CI green on ddd1"'
again; head_is eee1
decide
check "a caller's allowance still counts: the one comment decide_pass allows is clean" [ "$CLEAN" = 1 ]

scenario "56. a Claude-built lane: a head that moved voids the verdict, whenever it moved and whatever GitHub says"
opus
head_is aaa1; print aaa2 > "$FAKE_STATE/review-push"; ci aaa2 pending
decide
check "moved during the review: CLEAN=0, though the review was clean and the old head green" [ "$CLEAN" = 0 ]
check "no second review and no fix stage: it holds" [ "$(reviews):$(fixes)" = 1:0 ]
check "one hold line saying so, and what the old review said" eval '[ "$(holds)" = 1 ] && held "VOID (the head moved from aaa1 to aaa2, and the review of the old head said CLEAN); CI pending on the new head aaa2"'
check "the old head's green is never read as this round's" [ "$(reads aaa1)" = 0 ]
again; head_is bbb1; ci bbb1 pending+push; print bbb2 > "$FAKE_STATE/pushes"; ci bbb2 success
decide
check "moved during the wait for GitHub, to a green head: still void" eval '[ "$CLEAN" = 0 ] && held "VOID (the head moved from bbb1 to bbb2"'
again; head_is ccc1; ci ccc1 success+push; print ccc2 > "$FAKE_STATE/pushes"; ci ccc2 success
decide
check "moved as green was read: a green on a commit already replaced does not count" eval '[ "$CLEAN" = 0 ] && held "VOID (the head moved from ccc1 to ccc2"'
again; FAKE_REVIEW_POSTS=2; head_is ddd1; print ddd2 > "$FAKE_STATE/review-push"; ci ddd2 failure
decide
unset FAKE_REVIEW_POSTS
check "a NOT CLEAN verdict is voided the same way, in one line" eval '[ "$(holds)" = 1 ] && held "VOID (the head moved from ddd1 to ddd2, and the review of the old head said NOT CLEAN (2 new comment(s))); CI red on the new head ddd2"'
again; head_is eee1; : > "$FAKE_STATE/review-push"
decide
check "GitHub stops giving the head after the review: not clean" eval '[ "$CLEAN" = 0 ] && held "CLEAN; CI unread: GitHub did not give the head commit"'
again; : > "$FAKE_STATE/head"
decide
check "GitHub gives no head before the pass: no review, held" eval '[ "$CLEAN:$(reviews)" = 0:0 ] && logged "LEFT FOR THE DIRECTOR, no deciding pass: GitHub did not give its head commit"'
check "... and the slot is free again"           [ ! -e "$LANE_LOCK_DIR/decide.lock" ]

scenario "56b. a Claude-built lane whose PR conflicts with main: the verdict comes back with that at once, not after the no-run limit"
opus
LANE_GREEN_NONE_TRIES=15
head_is aaa1; ci aaa1 none; print CONFLICTING > "$FAKE_STATE/mergeable"
decide
check "CLEAN=0, one review, no fix stage"        [ "$CLEAN:$(reviews):$(fixes)" = 0:1:0 ]
check "one read of the head"                     [ "$(reads aaa1)" = 1 ]
check "one hold line, with the verdict and why no run" eval '[ "$(holds)" = 1 ] && held "CLEAN; CI no run on aaa1: it conflicts with main, and GitHub starts none until the branch is synced"'

scenario "57. a Claude-built lane: a pass that did not really run is never clean, whatever GitHub says"
opus
head_is aaa1; FAKE_CLAUDE_MODE=fail_fable LANE_DECIDE_FALLBACK_MODEL=claude-sonnet-5-5
decide
check "downgraded, and green: CLEAN=0"           [ "$STAGE_DOWNGRADED:$CLEAN" = 1:0 ]
check "... held with both"                       eval '[ "$(holds)" = 1 ] && held "NOT CLEAN (the review did not run properly); CI green on aaa1"'
again; unset LANE_DECIDE_FALLBACK_MODEL; head_is bbb1
decide
check "errored on every attempt, and green: CLEAN=0" eval '[ "$STAGE_OK:$CLEAN" = 0:0 ] && held "NOT CLEAN (the review did not run properly); CI green on bbb1"'
check "... with the slot released"               [ ! -e "$LANE_LOCK_DIR/decide.lock" ]
again; FAKE_CLAUDE_MODE=empty; head_is ccc1
decide
check "empty, and green: CLEAN=0"                eval '[ "$CLEAN" = 0 ] && held "NOT CLEAN (the review did not run properly); CI green on ccc1"'
again; FAKE_CLAUDE_MODE=hang; head_is ddd1
decide
check "idle-killed, and green: CLEAN=0"          eval '[ "$STAGE_IDLEKILL:$CLEAN" = 1:0 ] && held "NOT CLEAN (the review did not run properly); CI green on ddd1"'
again; FAKE_CLAUDE_MODE=success; head_is eee1; print > "$FAKE_STATE/review-breaks-comments"
decide
rm -f "$FAKE_STATE/comments-down"
check "the count stops answering after the pass, and green: CLEAN=0" eval '[ "$CLEAN" = 0 ] && held "NOT CLEAN (its comment count was unavailable); CI green on eee1"'

scenario "58. a Claude-built lane: anything but green is not clean, holds with its name, and costs no fix stage"
opus
head_is aaa1; ci aaa1 cancelled
decide
check "cancelled"                                eval '[ "$CLEAN:$(fixes)" = 0:0 ] && held "CLEAN; CI cancelled on aaa1"'
again; FAKE_GH_RUNS_DOWN=1; head_is bbb1; ci bbb1 none
decide
unset FAKE_GH_RUNS_DOWN
check "unknown: GitHub silent is not 'no run'"   eval '[ "$CLEAN:$(fixes)" = 0:0 ] && held "CLEAN; CI unknown: GitHub did not answer about bbb1"'
again; head_is ccc1; ci ccc1 none
decide
check "no run, after the no-run limit"           eval '[ "$CLEAN:$(fixes):$(reads ccc1)" = 0:0:3 ] && held "CLEAN; CI no run started on ccc1 after 3 polls"'
again; LANE_GREEN_TRIES=3; head_is ddd1; ci ddd1 pending
decide
check "pending past the limit is never green"    eval '[ "$CLEAN:$(fixes):$(reads ddd1)" = 0:0:3 ] && held "CLEAN; CI \"Run BeanPool Test-All Pipeline\" still pending on ddd1 after 3 polls"'
check "each of them one hold line"               [ "$(holds)" = 1 ]
again; head_is eee1; ci eee1 none; print success > "$FAKE_STATE/run-eee1"
decide
check "a finished run with no required check never reads as green" eval '[ "$CLEAN" = 0 ] && held "CLEAN; CI \"Run BeanPool Test-All Pipeline\" still pending on eee1"'
again; LANE_GREEN_TRIES=6; head_is fff1; ci fff1 failure; print cancelled > "$FAKE_STATE/run-fff1"
decide
check "required check failed, run cancelled: reads cancelled" eval '[ "$CLEAN" = 0 ] && held "CLEAN; CI cancelled on fff1"'

scenario "59. a Claude-built lane: a PR of only .md files has no run to wait for; guide pages do get one"
opus
head_is aaa1; ci aaa1 none; print -l README.md docs/notes.md > "$FAKE_STATE/files"
decide
check "CLEAN=1, one review, one read"            [ "$CLEAN:$(reviews):$(reads aaa1)" = 1:1:1 ]
check "no hold line"                             [ "$(holds)" = 0 ]
again; LANE_GREEN_NONE_TRIES=5; head_is bbb1; ci bbb1 none none success; print -l README.md packages/beanpool-guide/content/x.md > "$FAKE_STATE/files"
decide
check "guide pages: the lane waited for the run" [ "$CLEAN:$(reviews):$(reads bbb1)" = 1:1:3 ]
again; LANE_GREEN_NONE_TRIES=2; head_is ccc1; ci ccc1 none; print -l README.md src/a.ts > "$FAKE_STATE/files"
decide
check "Markdown plus code still needs a run"     eval '[ "$CLEAN" = 0 ] && held "CLEAN; CI no run started on ccc1"'

scenario "60. a Claude-built lane: decide_pass and land's post-sync pass take the same path"
opus
FAKE_GH_PR=42
head_is aaa1; ci aaa1 pending success
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
show
check "decide_pass: runs beside GitHub, clean and green, then land holds it" eval '[ "$CLEAN" = 1 ] && [ "$(cat "$FAKE_STATE/ci-reads-at-run-1")" = 0 ] && logged "PR #42 is green and clean — HELD for the maintainer"'
again; head_is bbb1; ci bbb1 failure
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
check "decide_pass: a red goes no further than the hold" eval '[ "$CLEAN" = 0 ] && [ "$(holds)" = 1 ] && held "CLEAN; CI red on bbb1" && logged "PR #42 NOT clean — left open" && not_logged "HELD for the maintainer"'
again; head_is ccc1; ci ccc1 none; ci ccc2 pending success; print ccc2 > "$FAKE_STATE/pushes"
{ land 42 hold; } >> "$LOG" 2>&1
check "land: the sync stage ran, then the post-sync pass" eval 'logged "syncing with main" && [ "$(line_of "SYNC-feat-x started")" -lt "$(line_of "CCR-feat/x-sync started")" ]'
check "... on the pushed head, before GitHub had read it" eval 'brief_has claude.prompt-2 "head ccc2" && brief_has claude.prompt-2 "just synced" && [ "$(reads ccc2)" -ge 2 ]'
check "... then both came back, and land held it" eval '[ "$CLEAN" = 1 ] && logged "#42 is clean and green on ccc2" && logged "HELD for the maintainer"'
again; head_is ddd1; ci ddd1 none; ci ddd2 failure; print ddd2 > "$FAKE_STATE/pushes"
{ land 42 hold; } >> "$LOG" 2>&1
check "land: a red after the sync holds with both, and goes no further" eval '[ "$(holds)" = 1 ] && held "CLEAN; CI red on ddd2" && logged "post-sync review of #42 did not come back clean" && not_logged "HELD for the maintainer"'

scenario "61. watch.sh wakes on a round coming back, with both results in its headline; the lane's last line shows in the same wake"
print -l '#!/bin/zsh' "source ${(qq)LIB}" 'round_hold 45 "NOT CLEAN (2 new comment(s))" "red on aaa1"' 'CLEAN=0 PR=45' "$done_line" > "$T/run-selftestround.sh"
zsh "${HERE:h}/start.sh" "$T/run-selftestround.sh" > /dev/null 2>&1 &
sleep 2
watch_now "$T/w-round.out"; woke_round=$WOKE
watch_now "$T/w-round2.out"; woke_round2=$WOKE
wait 2>/dev/null
cat "$T/w-round.out" >> "$LOG"
show
check "woke, once"                               [ "$woke_round:$woke_round2" = 1:0 ]
check "the headline has the verdict and CI"      grep -qE "REVIEW AND CI BACK on lane selftestround at [0-9:]+ — verdict NOT CLEAN \(2 new comment\(s\)\); CI red on aaa1" "$T/w-round.out"
check "it does not say the PR was not reviewed"  eval '! grep -q "NOT REVIEWED" "$T/w-round.out"'
check "the lane's last line wakes with it"       grep -qE "selftestround at [0-9:]+ — clean=0, PR #45, held for the director" "$T/w-round.out"
check "printed no shell errors"                  eval '! grep -qE "bad option|bad pattern|command not found|parse error|read-only" "$T/w-round.out"'

scenario "62. a Claude-built lane labels its PR tier-A, so board.sh sends it first; a failed label costs a log line, never the lane; an AGY-built lane gets none"
label_calls(){ calls gh.calls '^gh pr edit'; }
opus
FAKE_GH_PR=42; head_is aaa1
{ review feat/x; } >> "$LOG" 2>&1
show
check "CLEAN=1"                                  [ "$CLEAN" = 1 ]
check "the label went on its PR, once"           eval 'grep -qxF "gh pr edit 42 -R example/fake --add-label tier-A" "$FAKE_STATE/gh.calls" && [ "$(label_calls)" = 1 ]'
check "the name is the one board.sh reads"       grep -q 'tier-a' "${HERE:h:h}/merge-queue/board.sh"
again; rm -f "$FAKE_STATE/gh.calls"; FAKE_GH_LABEL_DOWN=1; head_is bbb1
{ review feat/x; } >> "$LOG" 2>&1
check "a label GitHub refuses: tried as any read, then a log line" eval '[ "$(label_calls)" = 4 ] && logged "could not add tier-A to #42"'
check "... and the lane carries on to its review, and to CLEAN" [ "$CLEAN:$(reviews)" = 1:1 ]
unset FAKE_GH_LABEL_DOWN
again; rm -f "$FAKE_STATE/gh.calls"; FAKE_GH_PR=
{ review feat/x; } >> "$LOG" 2>&1
check "no PR: nothing to label"                  eval '[ "$(label_calls)" = 0 ] && logged "no PR for feat/x"'
again; rm -f "$FAKE_STATE/gh.calls"; head_is ddd1
{ decide_pass 42 feat/x; } >> "$LOG" 2>&1
check "a lane that goes straight to decide_pass gets it too" [ "$(label_calls)" = 1 ]
again; rm -f "$FAKE_STATE/gh.calls"; LANE_BUILD_BACKEND=agy LANE_WT=$T/repo/.claude/worktrees/lane-selftest; FAKE_GH_PR=42; head_is ccc1
{ review feat/x; } >> "$LOG" 2>&1
check "the control: an AGY-built lane's review ran, and it got no label" eval '[ "$CLEAN" = 1 ] && [ "$(label_calls)" = 0 ]'

print
print "selftest: $PASS passed, $FAILS failed"
if [ "$KEEP" = 1 ]; then print "kept $T"; else
  git -C "$T/repo" worktree list --porcelain | awk '/^worktree /{print substr($0,10)}' | while read -r w; do
    [ "$w" = "$T/repo" ] || git -C "$T/repo" worktree remove --force --force "$w" >/dev/null 2>&1
  done
  rm -rf "$T"
fi
(( FAILS == 0 ))
