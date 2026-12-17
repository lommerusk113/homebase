// Dashboard over Claude Code transcripts in ~/.claude/projects. Only types into its own tmux sessions.
// Entry point: config, startup and the router. Everything else lives in server/ (see server/README.md); what the unit tests (tests/unit/) use is re-exported here.
import './server/clock.mjs'; // first: a test clock (HOMEBASE_CLOCK_OFFSET_FILE) must be in place before any module reads the time
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { transcript, agentFeed } from './server/transcripts.mjs';
import { mergeQueue, queueStops } from './server/queue.mjs';
import { polledSessions, startingChats, olderChat, projectOf } from './server/sessions.mjs';
import { refreshAll, refreshInfo, isGitLab, rebaseMr, prs, swr } from './server/forge.mjs';
import { milestones, warmMilestones } from './server/milestones.mjs';
import { reviewRequest, reviewsWithFindings, loadReviewsSent, markReviewSent } from './server/reviews.mjs';
import { limits } from './server/limits.mjs';
import { log } from './server/log.mjs';
import { switchesToManual, unmarkManual, markManual, MANUAL_SWITCH } from './server/manual.mjs';
import { MAX_SEND, withLock, liveTmux, helpers, tmuxName } from './server/tmux.mjs';
import { byTmux as streamByTmux, view as streamView, answer as streamAnswer, stepIn, shutdown as stopStreams, resumeOpen } from './server/stream.mjs';
import { startIssue, startReview, startFeature } from './server/start.mjs';
import { createProject, cloneProject, openProject, githubProjects, localProjects, publicConfig } from './server/newproject.mjs';
import { startupDialog, answerStartup, paneQuestion, answerQuestion, cancelQuestion, confirmModelSwitch } from './server/startup.mjs';
import { send, holdSend, heldOf, runningTwice, keepModelSetting, sendToNew, interrupt, clearChat, compactChat, restartChat, settleCommand } from './server/control.mjs';
import { localHosts, allowedHost, allowedOrigin, tokenOk, ownerOnly, errorReply } from './server/security.mjs';
import { remoteFrom, setupPairing, isRemote, remoteHosts, loginOk, isPairedRequest, pair, deviceOf, cookieOf, deviceCookie, pairPage, newCode, pairedDevices, revoke } from './server/pairing.mjs';
import { readConfigFile, repoPaths } from './server/account.mjs';
import { STATIC, BUILD, CSP, vendorPath, sendRevalidated, serveVendor, webTags, serveWeb } from './server/static.mjs';
import { saveUpload, readUpload } from './server/uploads.mjs';
import { saveSeen } from './server/rules.mjs';
import { readTracked, saveTracked } from './server/tracked.mjs';
import { saveSaver, syncSaver } from './server/saver.mjs';
import { readChecks, saveChecks } from './server/checks.mjs';
import { loadHandled, markHandled } from './server/handled.mjs';
import { loadDismissed, dismiss } from './server/dismissed.mjs';
import { loadPins, pin } from './server/pins.mjs';
import { loadReports, report, markMcp } from './server/reports.mjs';
import { loadSends, logHousekeeping } from './server/sendlog.mjs';
import { setAutoSender } from './server/autosend.mjs';
import { loadNotices, noticeHelpers } from './server/notices.mjs';
import { loadRetries } from './server/autoretry.mjs';
import { cleanupWorktrees } from './server/worktrees.mjs';
import { loadIdleClosed, closeIdleChats, closeChat, prepareWrite, resumeOlder } from './server/idle.mjs';
import { markViewed, liveFacts, paneState } from './server/liveness.mjs';
import { liveSessions } from './server/entries.mjs';
import { loadReviewers, startReviewer, markFindingsSent } from './server/reviewer.mjs';
import { startActionHelper } from './server/actions.mjs';
import { loadHelpers, startHelper, closeHelper, reopenHelper, readHelper, chatIn, callerChat, parentOf, parentTmux, findHelper, helperView, ahead, writeToken, reapHelpers, isHidden } from './server/helpers.mjs';

import { version, replaceSelf, listenRetry } from './server/reload.mjs';
import { vapidKeys, validSub, addSub, removeSub, removeDeviceSubs, readSubs, watchSessions, watchedAt, pageFocused } from './server/push.mjs';
import { diff } from './server/diff.mjs';
import { claim, release, sentRows, loadSent, saveSent, mergeRefusal } from './server/once.mjs';
import { pushSession } from './server/gitpush.mjs';
import { doctor, setup, unsetup, missingTools, readClaudeVersion, versionWarning } from './server/setup.mjs';

export { readTail, filesTouched, unwrapPasted } from './server/entries.mjs';
export { splitTopic, splitTldr, gateRuns, toolSummary, RISKY, latestTopic, queuedPrompts } from './server/summaries.mjs';
export { chatItems, chatFeed } from './server/feed.mjs';
export { askList, optionLabels, waitingOn, waitingAsk, waitingQuestion } from './server/asks.mjs';
export { pendingAsk, pendingQuestion, askMarker, markIdle, markerAsk, helperAsk, openToolUse, askingHelper, turnState, turnPrompts, spawnPrompts } from './server/turns.mjs';
export { addUsage, readUsage, formatDuration, formatTokens } from './server/usage.mjs';
export { repoName, repoPath, agentStage, agentStatus, summarizeAgent, stepOf, status, lastActivity, summarize, sentSummaries } from './server/sessions.mjs';
export { pipelineOf, ciOf, issueOf, mentionsMr, limiter, dedupe, refetch, refreshDue, excerpt, withThreads, isBot, humanComments, fetchComments, signedIn, me, repoOfUrl, swrEntry, swr, cached, refreshAll, refreshInfo } from './server/forge.mjs';
export {
    gateFor, toGate, rowOf, sameRepo, worksOnMr, requestFor, workItems, milestoneOf, itemUpdated
} from './server/items.mjs';
export { reviewRows, githubReviewRows, reviewPrompt } from './server/reviews.mjs';
export { keepMilestone, worksOn, groupIssues, mergeMilestones, mergeGroups, activeMilestones, noMilestones, mineView } from './server/milestones.mjs';
export { limitsOf, peakLimits, contextOf } from './server/limits.mjs';
export { parseLog, branchOf, markPushed, chatMilestones, nestCommits, groupByDay } from './server/log.mjs';
export { tmuxArgs, tmuxFor, withLock, findClearedSuccessor, linkClears, NEW_TMUX, mapNewProjects, startingProjects, sendSteps, refuseIfLiveElsewhere } from './server/tmux.mjs';
export { paneIdle, parseDialog, parseQuestion, answerQuestion, cancelQuestion, questionOpen, selectSteps, answerStartup, trustFolder, trustNewProject } from './server/startup.mjs';
export { refuseIfBusy, restartChat, promptUp, send, runningTwice, interrupt } from './server/control.mjs';
export { localHosts, allowedHost, allowedOrigin, tokenOk } from './server/security.mjs';
export { remoteFrom, setupPairing, newCode, pair, deviceOf, cookieOf, deviceCookie, pairedDevices, revoke, isRemote, loginOk, isPairedRequest, pairPage, CODE_TTL_MS, MAX_FAILS, FAIL_WINDOW_MS } from './server/pairing.mjs';
export { validName, mergeConfig, loadConfig, createProject, cloneProject, openProject, allowedDir, githubProjects, localProjects, DEFAULTS as NEW_PROJECT_DEFAULTS } from './server/newproject.mjs';
export { validateStart, branchSlug, takenBy, startPrompt, startIssue, startReview, startFeature, prepareWorktree, targetOf } from './server/start.mjs';
export { vendorPath } from './server/static.mjs';
export { accountOf, readToken, ghRun, scrub, cleanLinks, parseLinks } from './server/account.mjs';
export { saveUpload, readUpload, UPLOAD_MAX, UPLOAD_NAME } from './server/uploads.mjs';
export { saveSeen, readSeen } from './server/rules.mjs';
export { readTracked, saveTracked, validTracked } from './server/tracked.mjs';
export { saverOn, saveSaver, syncSaver, saverRules, SAVER_RULE } from './server/saver.mjs';
export { isStale, serverMtime, pageHash } from './server/reload.mjs';
export { parseNumstat, parseNameStatus, parseStatus, changes, fileBody, diffFolder, diff, MAX_DIFF_BYTES } from './server/diff.mjs';

const PORT = Number(process.env.PORT ?? 4321);
const DEMO = !!process.env.HOMEBASE_DEMO; // set by scripts/demo.mjs for the server it starts on invented data

async function readBody(req, max) {

    let data = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
        data += chunk;
        if (data.length > max) {
            throw Object.assign(new Error('message too long'), { status: 413 });
        }
    }

    return data;
}

const DATA_DIR = process.env.HOMEBASE_DIR ?? join(homedir(), '.claude', 'homebase');
const UPLOAD_DIR = join(DATA_DIR, 'uploads');
const TOKEN = randomBytes(32).toString('hex');
const SECURITY_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
if (import.meta.url === `file://${process.argv[1]}`) {
    if (process.argv.includes('--doctor')) {
        const { lines, failed } = doctor();
        console.log(lines.join('\n'));
        process.exit(failed ? 1 : 0);
    }
    if (process.argv.includes('--setup')) {
        console.log(await setup());
        process.exit(0);
    }
    if (process.argv.includes('--unsetup')) {
        console.log(await unsetup());
        process.exit(0);
    }
    if (process.argv.includes('--demo')) {
        await (await import('./scripts/demo.mjs')).runDemo();
    }
    const missing = DEMO ? [] : missingTools(); // the demo starts no chats
    if (missing.length) {
        console.warn(`Warning: ${missing.join(' and ')} not found on PATH, so Homebase cannot start chats (run: node server.mjs --doctor)`);
    }
    if (!DEMO && readClaudeVersion() && versionWarning()) {
        console.warn(`Warning: ${versionWarning()}`);
    }
    if (process.env.HOMEBASE_LAN) {
        throw new Error('HOMEBASE_LAN is gone: use Homebase from another device through Tailscale and pairing (README, "Use from your phone")');
    }
    const REMOTE = remoteFrom(readConfigFile(), PORT);
    setupPairing(join(DATA_DIR, 'devices.json'), REMOTE);
    ownerOnly(DATA_DIR);
    loadHandled(DATA_DIR);
    loadDismissed(DATA_DIR);
    loadPins(DATA_DIR);
    loadReports(DATA_DIR);
    loadSends(DATA_DIR);
    loadSent(DATA_DIR);
    loadRetries(DATA_DIR);
    setAutoSender(async (id, text) => { await prepareWrite(DATA_DIR, id); return send(id, text); }); // a canned send: an open question is refused, never declined
    loadReviewers(DATA_DIR);
    loadReviewsSent(DATA_DIR);
    loadHelpers(DATA_DIR);
    loadNotices(DATA_DIR);
    loadIdleClosed(DATA_DIR);
    writeToken(DATA_DIR, TOKEN); // for bin/homebase.mjs, owner-only
    warmMilestones();
    const kindOf = async key => (await polledSessions()).flatMap(s => s.items ?? []).find(i => i.key === key)?.state?.kind;
    const handler = async (req, res) => {
        for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
            res.setHeader(k, v);
        }
        const deny = (code, msg) => {
            res.statusCode = code;
            res.end(msg);
        };
        let url;
        try {
            url = new URL(req.url, 'http://x');
        } catch {
            return deny(400, 'bad request'); // a path like "//"; thrown, it would be an unhandled rejection that ends the server
        }
        const json = value => {
            res.setHeader('content-type', 'application/json');
            return res.end(JSON.stringify(value));
        };
        // POST + custom header: a cross-origin page can't send this without a preflight we never answer
        const isPost = path => url.pathname === path && req.method === 'POST' && req.headers['x-codetool'] === '1';
        // Both listeners are on 127.0.0.1; the remote one is reached only through tailscale serve (server/pairing.mjs).
        const remote = isRemote(req);
        const hosts = remote ? remoteHosts() : localHosts(PORT);
        if (!allowedHost(req.headers.host, hosts) || !allowedOrigin(req.headers.origin, hosts, remote ? ['https', 'http'] : ['http'])) {
            return deny(403, 'forbidden');
        }
        const site = req.headers['sec-fetch-site'];
        if (req.method === 'POST' && site !== undefined && site !== 'same-origin') {
            return deny(403, 'forbidden');
        }
        if (remote && !loginOk(req)) {
            return deny(403, 'forbidden');
        }
        // An unpaired remote device gets the pair page and the pair form's POST, nothing else.
        if (!isPairedRequest(req)) {
            const pairHtml = (code, message) => {
                res.statusCode = code;
                res.setHeader('content-type', 'text/html; charset=utf-8');
                res.setHeader('content-security-policy', CSP);
                res.setHeader('cache-control', 'no-store');
                res.setHeader('referrer-policy', 'same-origin'); // under no-referrer the form's POST would carry Origin: null
                return res.end(pairPage(message));
            };
            if (url.pathname === '/pair' && req.method === 'POST') {
                try {
                    const form = new URLSearchParams(await readBody(req, 1024));
                    res.setHeader('set-cookie', deviceCookie(pair(form.get('code'), form.get('name'))));
                    res.statusCode = 303;
                    res.setHeader('location', '/');
                    return res.end();
                } catch (e) {
                    return pairHtml(e.status ?? 400, e.message);
                }
            }
            if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
                return pairHtml(200);
            }
            return deny(401, 'pair this device first');
        }
        if (url.pathname.startsWith('/api/') && !tokenOk(req.headers['x-homebase-token'], TOKEN)) {
            return deny(401, 'unauthorized');
        }
        try {
            const file = Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname]; // not __proto__ and friends
            if (file) {
                res.setHeader('content-type', file[1]);
                const body = await readFile(new URL(`./public/${file[0]}`, import.meta.url));
                if (file[0] !== 'index.html') {
                    return sendRevalidated(req, res, body);
                }
                // The token reaches only a page served to a request that passed the Host and Origin checks above.
                // data-remote: a paired device, so the page leaves out what only the Mac can do (pairing).
                res.setHeader('content-security-policy', CSP);
                res.setHeader('cache-control', 'no-store');
                return res.end(String(body).replace('__HOMEBASE_TOKEN__', TOKEN).replace('__HOMEBASE_BUILD__', BUILD).replace('data-demo hidden', DEMO ? 'data-demo' : 'data-demo hidden').replace('<html ', remote ? '<html data-remote ' : '<html ').replace('<!-- homebase-web -->', webTags()));
            }
            if (await serveWeb(url.pathname, req, res)) {
                return;
            }
            const vendored = vendorPath(url.pathname);
            if (vendored && await serveVendor(vendored, req, res)) {
                return;
            }
            // The demo types nothing anywhere; a 409's text is what the chat shows under the unsent message or answer.
            if (DEMO && req.method === 'POST' && /^\/api\/(send|startup|question|handled|dismissed|pins|clear|compact|restart|interrupt|projects\/|helpers\/|server\/reload)/.test(url.pathname)) {
                throw Object.assign(new Error('This is the demo: nothing is sent to Claude'), { status: 409 });
            }
            // Pairing is managed on the Mac only, never by a remote device.
            if (url.pathname.startsWith('/api/pair/') && remote) {
                return deny(403, 'pair devices from the Mac');
            }
            if (isPost('/api/pair/code')) {
                return json(newCode());
            }
            if (url.pathname === '/api/pair/devices') {
                return json(pairedDevices());
            }
            if (isPost('/api/pair/revoke')) {
                const id = url.searchParams.get('id');
                if (!revoke(id)) {
                    return deny(404, 'no such device');
                }
                await removeDeviceSubs(DATA_DIR, id); // a revoked phone gets no more notifications either
                return res.end('ok');
            }
            if (url.pathname === '/api/sessions') {
                if (url.searchParams.has('focused')) {
                    pageFocused();
                }
                const list = await polledSessions();
                watchSessions(DATA_DIR, list).catch(e => console.error(`push: ${e.message}`));
                return json(list);
            }
            // Work helpers (server/helpers.mjs), driven by bin/homebase.mjs from inside a chat's tmux; parent= is that tmux's name
            if (url.pathname.startsWith('/api/helpers')) {
                const q = url.searchParams, list = await polledSessions();
                const live = await liveFacts();
                const caller = q.get('parent') ?? callerChat(list, q)?.tmux ?? null; // the CLI's tmux, or the MCP's session
                if (isPost('/api/helpers/start')) {
                    if (remote) {
                        return deny(403, 'start helpers from the Mac');
                    }
                    const parent = parentOf(list, caller);
                    const h = await startHelper(DATA_DIR, parent, { brief: await readBody(req, MAX_SEND), title: q.get('title'), model: q.get('model') ?? undefined, base: q.get('base'), branch: q.get('branch'), worktree: !q.has('no-worktree') });
                    polledSessions.stale();
                    return json(h);
                }
                // step in: the helper's stream child is stopped and its session resumed in tmux cc-<id8> (server/stream.mjs stepIn)
                if (isPost('/api/helpers/tmux')) {
                    if (remote) {
                        return deny(403, 'step in from the Mac');
                    }
                    const h = findHelper(q.get('id'));
                    await prepareWrite(DATA_DIR, h.id); // a closed one re-opens; stepIn starts its tmux
                    const name = await stepIn(h);
                    polledSessions.stale();
                    return json({ tmux: name });
                }
                if (isPost('/api/helpers/stop')) {
                    const out = await closeHelper(DATA_DIR, q.get('id'), { keepWorktree: q.has('keep-worktree') });
                    polledSessions.stale();
                    return json(out);
                }
                // a closed helper open again, resumed in its own worktree (the row's Re-open, `homebase helper reopen`)
                if (isPost('/api/helpers/reopen')) {
                    const h = await reopenHelper(DATA_DIR, q.get('id'));
                    polledSessions.stale();
                    return json(h);
                }
                // to the caller's own helper, through send()'s checks; a button-like send, so an open question is not declined. A closed one is re-opened first.
                if (isPost('/api/helpers/send')) {
                    const h = findHelper(q.get('id'));
                    if (parentTmux(h) !== parentOf(list, caller).tmux) {
                        return deny(403, 'not a helper of this chat');
                    }
                    await prepareWrite(DATA_DIR, h.id); // a closed one re-opens; send() starts it (and waits for its prompt)
                    await send(h.id, await readBody(req, MAX_SEND));
                    return res.end('sent');
                }
                if (url.pathname === '/api/helpers' && req.method === 'GET') {
                    const parent = q.has('all') ? null : parentOf(list, caller);
                    const mine = [...helpers.values()].filter(h => (parent ? parentTmux(h) === parent.tmux : true) && (q.has('all') || !isHidden(h)));
                    return json(await Promise.all(mine.map(async h => ({ ...helperView(h, list, live), ahead: await ahead(h) }))));
                }
                const one = url.pathname.match(/^\/api\/helpers\/([\w-]{1,64})$/);
                if (one && req.method === 'GET') {
                    return json(readHelper(findHelper(one[1]), list, live));
                }
            }
            // `homebase status` from inside a chat: what it works on, for its row (server/reports.mjs); the chat is the caller's tmux
            if (isPost('/api/status')) {
                if (remote) {
                    return deny(403, 'chats report from the Mac');
                }
                const s = callerChat(await polledSessions(), url.searchParams); // helpers too
                if (!s) {
                    return deny(403, 'run this from a chat Homebase started (its tmux is not one of them)');
                }
                const body = await readBody(req, 4096);
                let input;
                try {
                    input = JSON.parse(body);
                } catch {
                    return deny(400, 'expected JSON');
                }
                // --mr resolves to a URL by the chat's own repo: !N on GitLab, #N on GitHub
                const repo = repoPaths.get(s.project);
                const forge = repo && { gitlab: isGitLab(repo), web: `https://${isGitLab(repo) || repo.host.includes('.') ? repo.host : 'github.com'}/${repo.path}` };
                await report(DATA_DIR, s.id, input, Date.now(), forge);
                polledSessions.stale();
                return res.end('ok');
            }
            // the MCP (bin/homebase-mcp.mjs) of a chat says it runs: its waiting state then comes from set_waiting, not its reply text
            if (isPost('/api/mcp')) {
                if (remote) {
                    return deny(403, 'chats report from the Mac');
                }
                markMcp(url.searchParams.get('parent') || url.searchParams.get('session'));
                return res.end('ok');
            }
            // `homebase manual off` from inside a chat: leaves manual mode; the caller's tmux is the chat. The reply is the agent's cue.
            if (isPost('/api/manual/off')) {
                if (remote) {
                    return deny(403, 'chats report from the Mac');
                }
                const s = url.searchParams.get('parent') ? chatIn(await polledSessions(), url.searchParams.get('parent')) : null;
                if (!s) {
                    return deny(403, 'run this from a chat Homebase started (its tmux is not one of them)');
                }
                unmarkManual(s.id);
                polledSessions.stale();
                return res.end('manual mode is off: carry on with your task');
            }
            // The board's projects, shared by the Mac and its paired devices
            if (url.pathname === '/api/tracked' && req.method === 'GET') {
                return json(await readTracked(DATA_DIR));
            }
            if (isPost('/api/tracked')) {
                await saveTracked(DATA_DIR, await readBody(req, 64 * 1024));
                return res.end('ok');
            }
            // Token saver: helpers on Sonnet (server/saver.mjs)
            if (url.pathname === '/api/saver' && req.method === 'GET') {
                return json(await syncSaver(await limits(), DATA_DIR));
            }
            if (isPost('/api/saver')) {
                return json(await saveSaver(await readBody(req, 1024), DATA_DIR, await limits()));
            }
            // Check commands the Stop hook runs before a chat may finish (server/checks.mjs); set with POST {commands: [...]}
            if (url.pathname === '/api/checks' && req.method === 'GET') {
                return json({ commands: readChecks(url.searchParams.get('project'), DATA_DIR) });
            }
            if (isPost('/api/checks')) {
                if (remote) {
                    return deny(403, 'set check commands from the Mac'); // they run as shell commands: a paired phone must not set them
                }
                return json(saveChecks(url.searchParams.get('project'), await readBody(req, 16 * 1024), DATA_DIR));
            }
            // A reply that wrongly says "needs you", marked as handled; an open question or permission prompt is not one
            if (isPost('/api/handled')) {
                await markHandled(DATA_DIR, url.searchParams.get('id'), url.searchParams.get('reply'));
                return res.end('ok');
            }
            // A row without an MR (a stopped or finished helper) the user is done with: hidden until that helper moves again
            if (isPost('/api/dismissed')) {
                await dismiss(DATA_DIR, url.searchParams.get('key'));
                polledSessions.stale();
                return res.end('ok');
            }
            // A row moved to another group by hand (column=auto drops the pin), held until the row's fp changes
            if (isPost('/api/pins')) {
                await pin(DATA_DIR, url.searchParams.get('key'), url.searchParams.get('column'), url.searchParams.get('fp'));
                polledSessions.stale();
                return res.end('ok');
            }
            // Review chat of an "In review" row: the row is looked up here, so only a row the board shows can be reviewed, in its own checkout
            if (isPost('/api/reviewer') || isPost('/api/reviewer/sent')) {
                const list = await polledSessions();
                const key = url.searchParams.get('key');
                const row = list.flatMap(s => s.items ?? []).find(i => i.key === key);
                if (!row) {
                    return deny(404, 'no such row');
                }
                if (url.pathname.endsWith('/sent')) {
                    await markFindingsSent(DATA_DIR, key);
                } else {
                    if (row.column !== 'review') {
                        return deny(409, 'only a row in review can be reviewed');
                    }
                    const cwd = row.worktreePath ?? list.find(s => s.id === row.sessionId)?.cwd;
                    if (!cwd || !existsSync(cwd)) {
                        return deny(409, 'the row has no checkout to review');
                    }
                    const repo = repoPaths.get(row.project);
                    const once = url.searchParams.get('once');
                    // its own key: a reviewer start is no click that holds the row in Doing (items.mjs reads sentRows by row key)
                    if (once && !claim(sentRows, `review:${once}`, row.state?.kind)) {
                        res.setHeader('x-homebase-once', '1');
                        return deny(409, 'Already sent');
                    }
                    try {
                        await startReviewer(DATA_DIR, { key, cwd, gitlab: !!repo && isGitLab(repo), sha: row.prState?.sha });
                    } catch (e) {
                        if (once) {
                            release(sentRows, `review:${once}`);
                        }
                        throw e;
                    }
                }
                polledSessions.stale();
                return res.end('ok');
            }
            // Rebase of a GitLab MR that is only behind its target: GitLab does it; a failure is a 409 and the page asks the chat
            if (isPost('/api/rebase')) {
                const key = url.searchParams.get('key');
                const row = (await polledSessions()).flatMap(s => s.items ?? []).find(i => i.key === key);
                if (row?.action?.kind !== 'rebase') {
                    return deny(409, 'This row has no GitLab rebase button any more: reload the board');
                }
                if (!claim(sentRows, `rebase:${key}`, row.prState?.sha)) {
                    return deny(409, 'Already rebasing');
                }
                try {
                    await rebaseMr(row.pr);
                } finally {
                    release(sentRows, `rebase:${key}`);
                    polledSessions.stale();
                }
                return res.end('ok');
            }
            // Rebase (a real conflict), Fix pipeline and Fix & reply: a fresh helper on the MR's branch, nested under its row
            // (server/actions.mjs). A repeat for the same MR and action answers with the running helper.
            // Open to a paired phone: the brief is fixed on the server from the row key, unlike /api/helpers/start
            if (isPost('/api/action')) {
                const key = url.searchParams.get('key');
                const list = await polledSessions();
                const row = list.flatMap(s => s.items ?? []).find(i => i.key === key);
                if (row?.action?.kind !== 'helper') {
                    return deny(409, 'This row has no helper button any more: reload the board');
                }
                const p = row.prState ?? {};
                const { helper, existing } = await startActionHelper(DATA_DIR, { key, pr: row.pr, project: row.project, title: row.title, source: p.branch, target: p.target, sha: p.sha, sessionId: row.sessionId }, row.action.helper, list);
                if (!existing && claim(sentRows, key, row.state?.kind)) {
                    sentRows.get(key).helper = true; // the row holds in Doing as "Sent to a helper" (items.mjs)
                    saveSent(DATA_DIR).catch(() => {});
                }
                polledSessions.stale();
                return json({ id: helper.id, existing });
            }
            // Merge (on=1) puts a GitLab MR in the merge queue, Unqueue (on=0) takes it out; server/queue.mjs works the queue off.
            // Only a row the board shows with that button, at the head the user saw
            if (isPost('/api/queue')) {
                const key = url.searchParams.get('key'), on = url.searchParams.get('on') !== '0';
                // answers from the board's cached rows: the user waits on this, and the queue itself (server/queue.mjs) only merges on
                // the forge's settled answer at the head. A new comment or a withdrawn approval is looked up again from the next poll on
                const row = (await polledSessions()).flatMap(s => s.items ?? []).find(i => i.key === key);
                const refused = on ? mergeRefusal(row, url.searchParams.get('sha')) : row?.action?.kind !== 'unqueue' && 'This MR is not in the merge queue any more: reload the board';
                if (refused) {
                    return deny(409, refused);
                }
                if (on) {
                    mergeQueue.set(row.pr, { at: Date.now(), project: row.project, target: row.prState.target, step: null });
                    queueStops.delete(row.pr);
                    [prs.get(key), swr.get(`comments:${key}`)].forEach(hit => { if (hit) { hit.at = 0; } }); // expired, not dropped: the next poll asks again
                } else {
                    mergeQueue.delete(row.pr);
                }
                polledSessions.stale();
                return res.end('ok');
            }
            if (isPost('/api/rules/seen')) {
                await saveSeen(await readBody(req, 4 * 1024));
                return res.end('ok');
            }
            if (url.pathname === '/api/version') {
                return json(await version());
            }
            // Local only: a paired phone can't restart the Mac's server.
            if (isPost('/api/server/reload')) {
                if (remote) {
                    return deny(403, 'reload the server from the Mac');
                }
                res.end('ok');
                await stopStreams().catch(e => console.error(`helpers: ${e.message}`)); // left running for the new server to adopt
                return replaceSelf(listeners, PORT, join(DATA_DIR, 'server.log'), () => resumeOpen()); // a failed reload takes them back
            }
            if (url.pathname === '/api/push/key') {
                return json({ key: (await vapidKeys(DATA_DIR)).publicKey });
            }
            if (isPost('/api/push/subscribe') || isPost('/api/push/unsubscribe')) {
                // The gate above already turned unpaired remote devices away; checked again here so a change there can't open this.
                if (!isPairedRequest(req)) {
                    return deny(401, 'pair this device first');
                }
                let input;
                try {
                    input = JSON.parse(await readBody(req, 4096));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                if (url.pathname === '/api/push/unsubscribe') {
                    await removeSub(DATA_DIR, String(input?.endpoint));
                    return res.end('ok');
                }
                if (!validSub(input)) {
                    return deny(400, 'not a push subscription from a known push service');
                }
                await addSub(DATA_DIR, input, remote ? deviceOf(cookieOf(req.headers.cookie))?.id : undefined);
                return res.end('ok');
            }
            if (isPost('/api/send')) {
                const body = await readBody(req, MAX_SEND);
                // a row button's send: a repeat of the same row at the same state kind is refused (a second click, a second device)
                const once = url.searchParams.get('once');
                if (once && !claim(sentRows, once, await kindOf(once))) {
                    res.setHeader('x-homebase-once', '1'); // the client's quiet "Already sent", not an error
                    return deny(409, 'Already sent');
                }
                if (once) {
                    saveSent(DATA_DIR).catch(() => {});
                }
                if (url.searchParams.has('housekeeping') && url.searchParams.get('id')) {
                    logHousekeeping(url.searchParams.get('id'), body); // Homebase's note ("Load new rules"): no answer from the user
                }
                try {
                if (url.searchParams.has('tmux')) {
                    await sendToNew(url.searchParams.get('tmux'), body, { dir: DATA_DIR }); // a new project's chat that has no transcript yet
                } else {
                    const pick = /^\/model \w+$/.test(body.trim());
                    const restore = pick ? await keepModelSetting().catch(() => null) : null; // a pick is for this chat only
                    // a pick also confirms Claude's "Switch model?"; a plain send never answers anything. A slash command's
                    // panel is read and closed (settleCommand), and comes back as JSON for the chat to show
                    const slash = body.trim().startsWith('/');
                    let result = null, said = 'ok';
                    const chatId = url.searchParams.get('id');
                    // the user typed into a chat that runs on its own: it goes manual, and this message carries the rule once
                    const typed = !url.searchParams.has('canned'); // a button's message never declines an open question
                    const toManual = typed && !slash && switchesToManual((await polledSessions()).find(x => x.id === chatId), helpers.has(chatId));
                    const text = toManual ? `${MANUAL_SWITCH}\n\n${body}` : body;
                    let held = false;
                    try {
                        await prepareWrite(DATA_DIR, chatId); // a closed helper or idle-closed chat re-opens, then send() starts it
                        await send(chatId, text, null, {
                            answered: () => { said = 'answered'; }, // typed into the open question's text box
                            typed,
                            after: pick || slash ? async name => {
                                if (pick) {
                                    await confirmModelSwitch(name).catch(() => false);
                                    await restore?.();
                                }
                                result = await settleCommand(name, body.trim()).catch(() => null);
                            } : null
                        });
                    } catch (e) {
                        if (!e.compacting || slash) {
                            throw e;
                        }
                        holdSend(chatId, text, { typed }); // answered now; typed once the compaction ends
                        held = true;
                    }
                    if (toManual) {
                        markManual(chatId);
                        polledSessions.stale();
                    }
                    if (held) {
                        return res.end('held');
                    }
                    const warning = await runningTwice(url.searchParams.get('id'));
                    if (result) {
                        return json({ ...result, warning });
                    }
                    return res.end(warning ?? said); // sent; any other text is a warning
                }
                return res.end('ok');
                } catch (e) {
                    if (once) {
                        release(sentRows, once); // a failed send is retried with the same key
                        saveSent(DATA_DIR).catch(() => {});
                    }
                    throw e;
                }
            }
            if (isPost('/api/upload')) {
                res.setHeader('connection', 'close'); // a refused body is not read to the end
                return json({ path: await saveUpload(req, req.headers['content-type'], req.headers['content-length'], UPLOAD_DIR) });
            }
            if (url.pathname.startsWith('/api/upload/') && req.method === 'GET') {
                const img = await readUpload(url.pathname.slice('/api/upload/'.length), UPLOAD_DIR);
                if (!img) {
                    return deny(404, 'not found');
                }
                res.setHeader('content-type', img.type);
                res.setHeader('cache-control', 'private, max-age=31536000, immutable'); // a name is never reused
                return res.end(img.body);
            }
            if (url.pathname === '/api/starting') {
                return json(await startingChats());
            }
            if (url.pathname === '/api/startup' && req.method === 'GET') {
                return json({ dialog: await startupDialog(url.searchParams.get('tmux')) });
            }
            if (isPost('/api/startup')) {
                const t = url.searchParams.get('tmux');
                await withLock(t, () => answerStartup(t, Number(url.searchParams.get('option')), url.searchParams.get('label')));
                return res.end('ok');
            }
            // a stream helper's question is its child's pending request (server/stream.mjs), not a pane
            const streamer = url.pathname === '/api/question' ? streamByTmux(url.searchParams.get('tmux')) : null;
            if (url.pathname === '/api/question' && req.method === 'GET') {
                return json({ question: streamer ? streamView(streamer.id).question : await paneQuestion(url.searchParams.get('tmux')) });
            }
            if (streamer && isPost('/api/question')) {
                await prepareWrite(DATA_DIR, streamer.id);
                streamAnswer(streamer, Number(url.searchParams.get('option')), url.searchParams.get('label'), { dismiss: url.searchParams.has('dismiss') });
                polledSessions.stale();
                return res.end('ok');
            }
            if (isPost('/api/question') && url.searchParams.has('dismiss')) {
                const t = url.searchParams.get('tmux');
                await withLock(t, () => cancelQuestion(t));
                return res.end('ok');
            }
            if (isPost('/api/question')) {
                const t = url.searchParams.get('tmux');
                await prepareWrite(DATA_DIR, (await polledSessions()).find(x => x.tmux === t)?.id); // an idle-closed chat re-opens
                await withLock(t, () => answerQuestion(t, Number(url.searchParams.get('option')), url.searchParams.get('label'), { seen: url.searchParams.get('seen') }));
                return res.end('ok');
            }
            if (isPost('/api/clear')) {
                await prepareWrite(DATA_DIR, url.searchParams.get('id'));
                await clearChat(url.searchParams.get('id'));
                return res.end('ok');
            }
            if (isPost('/api/compact')) {
                await prepareWrite(DATA_DIR, url.searchParams.get('id'));
                await compactChat(url.searchParams.get('id'));
                return res.end('ok');
            }
            if (isPost('/api/restart')) {
                await prepareWrite(DATA_DIR, url.searchParams.get('id'));
                await restartChat(url.searchParams.get('id'));
                return res.end('ok');
            }
            if (isPost('/api/push')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 1024));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                return json(await pushSession(input?.session));
            }
            // a main or manual chat row's Dismiss: ends its Claude and tmux now, its transcript and row stay (server/idle.mjs)
            if (isPost('/api/chats/close')) {
                const out = await closeChat(DATA_DIR, url.searchParams.get('id'), await polledSessions(), await liveTmux(), await liveSessions());
                polledSessions.stale();
                return json(out);
            }
            // the empty board's "Resume last chat": the newest main chat past the age window, resumed in its folder (server/idle.mjs)
            if (url.pathname === '/api/last-chat') {
                const last = await olderChat();
                return json(last && { ...last, project: await projectOf(last.cwd) });
            }
            if (isPost('/api/chats/resume')) {
                const last = await olderChat();
                if (!last || last.id !== url.searchParams.get('id')) {
                    return deny(404, 'no such older chat');
                }
                polledSessions.stale();
                return json({ ok: await resumeOlder(DATA_DIR, last), id: last.id, dir: last.cwd, name: await projectOf(last.cwd), tmux: tmuxName(last.id) });
            }
            if (isPost('/api/interrupt')) {
                await prepareWrite(DATA_DIR, url.searchParams.get('id'));
                await interrupt(url.searchParams.get('id'));
                return res.end('ok');
            }
            if (isPost('/api/projects/new') || isPost('/api/projects/clone') || isPost('/api/projects/open')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 4096));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                return json(await ({ '/api/projects/new': createProject, '/api/projects/clone': cloneProject, '/api/projects/open': openProject })[url.pathname](input));
            }
            if (isPost('/api/issues/start')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 1024));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                return json(await startIssue(input));
            }
            if (isPost('/api/features/start')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 4096));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                const out = await startFeature(input);
                polledSessions.stale();
                return json(out);
            }
            if (isPost('/api/reviews/start')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 1024));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                return json(await startReview(input));
            }
            if (url.pathname === '/api/projects/github') {
                return json(await githubProjects());
            }
            if (url.pathname === '/api/projects/local') {
                return json(await localProjects());
            }
            if (url.pathname === '/api/projects/config') {
                return json(await publicConfig());
            }
            // GET: { refreshing, lastRefreshedAt }; POST refreshes first and answers once the refetch is done
            if (url.pathname === '/api/refresh' && (req.method === 'GET' || req.headers['x-codetool'] === '1')) {
                if (req.method === 'POST') {
                    await refreshAll();
                }
                return json(refreshInfo());
            }
            // The findings of a review-requested row went into its review chat (sha: the head the row showed)
            if (isPost('/api/reviews/sent')) {
                let input;
                try {
                    input = JSON.parse(await readBody(req, 1024));
                } catch {
                    return deny(400, 'expected a JSON body');
                }
                if (!await reviewRequest(input?.url)) {
                    return deny(404, 'not a merge request that asks you for a review');
                }
                await markReviewSent(DATA_DIR, input.url, input.sha);
                return res.end('ok');
            }
            if (url.pathname === '/api/reviews') {
                return json(reviewsWithFindings(await polledSessions()));
            }
            if (url.pathname === '/api/milestones') {
                return json(await milestones(url.searchParams.get('project'), url.searchParams.get('milestone')));
            }
            if (url.pathname === '/api/log') {
                return json(await log(url.searchParams.get('project')));
            }
            if (url.pathname === '/api/limits') {
                const lim = await limits();
                await syncSaver(lim, DATA_DIR); // usage crossing the auto-on line flips the saver here, on the client's poll
                return json(lim);
            }
            // Read-only, for whoever may read a chat (paired devices too). The folder is the session's own, never the request's.
            if (url.pathname === '/api/diff' && req.method === 'GET') {
                const q = url.searchParams;
                return json(await diff(q.get('session'), q.get('item'), q.get('group'), q.get('file')));
            }
            if (url.pathname === '/api/agent-feed') {
                const q = url.searchParams;
                return json(await agentFeed(await polledSessions(), q.get('session'), q.get('agent'), q.get('max')));
            }
            if (url.pathname === '/api/transcript') {
                const id = url.searchParams.get('id');
                markViewed(id); // the open chat: never closed as idle (server/idle.mjs). Read-only: a closed chat re-opens on its next write (prepareWrite)
                const t = await transcript(url.searchParams.get('dir'), id, url.searchParams.get('max'));
                return json({ ...t, ...paneState((await polledSessions()).find(s => s.id === id)), held: heldOf(id) }); // the row's state: the pane says what the board says
            }
            res.statusCode = 404;
            res.end('not found');
        } catch (e) {
            const [status, text] = errorReply(e);
            if (res.headersSent) { // answered already (a reload's "ok"): nothing more to say, and setHeader would throw
                return res.end();
            }
            res.statusCode = status;
            if (e?.body) {
                return json(e.body);
            }
            res.end(text);
        }
    };
    const listeners = []; // [server, port], for replaceSelf
    const listen = (port, done) => {
        // the last guard: a rejection the handler's own catch misses would end the process
        const server = createServer((req, res) => handler(req, res).catch(e => {
            console.error(e);
            res.destroy();
        }));
        listeners.push([server, port]);
        listenRetry(server, port, done);
    };
    const listenLocal = () => listen(PORT, () => console.log(`Homebase on http://localhost:${PORT}`));
    if (REMOTE) { // the remote port first, so "Homebase on" means both listen
        listen(REMOTE.port, () => {
            console.log(`Remote access for https://${REMOTE.host} on 127.0.0.1:${REMOTE.port}; expose it with \`tailscale serve --bg http://127.0.0.1:${REMOTE.port}\``);
            listenLocal();
        });
    } else {
        listenLocal();
    }
    // The helper reaper (server/helpers.mjs): at start and every 60 s, closes the registered helpers that exited, idled or
    // waited too long, then the main chats idle for 15 min (server/idle.mjs). The demo touches nothing.
    // A helper whose turn ended tells its parent (server/notices.mjs), every 5 s; one pass at a time.
    let noticing = null;
    const notice = () => {
        noticing ??= (async () => noticeHelpers(await polledSessions(), await liveFacts()))()
            .catch(e => console.error(`helper notices: ${e.message}`))
            .finally(() => { noticing = null; });
    };
    const reap = async () => {
        try {
            if ((await reapHelpers(DATA_DIR, await polledSessions(), await liveFacts())).length) {
                polledSessions.stale();
            }
        } catch (e) {
            console.error(`helper reaper: ${e.message}`);
        }
        try { // main chats idle for 15 min (server/idle.mjs)
            if ((await closeIdleChats(DATA_DIR, await polledSessions(), await liveTmux(), await liveSessions())).length) {
                polledSessions.stale();
            }
        } catch (e) {
            console.error(`idle chats: ${e.message}`);
        }
    };
    // Issue worktrees (server/worktrees.mjs) of merged or closed MRs: removed when clean and unused, at start and every 5 min.
    const tidy = async () => {
        try {
            await cleanupWorktrees(await polledSessions(), await liveTmux());
        } catch (e) {
            console.error(`worktree cleanup: ${e.message}`);
        }
    };
    if (!DEMO) {
        // helper claudes the last server left running are adopted; one recorded mid-turn whose claude died gets a message to carry on
        resumeOpen().then(ids => ids.length && console.log(`resumed ${ids.length} helper(s) after the restart`), e => console.error(`helper resume: ${e.message}`));
        for (const sig of ['SIGTERM', 'SIGINT']) {
            process.once(sig, () => stopStreams().catch(() => {}).finally(() => process.exit(0)));
        }
        reap();
        setInterval(reap, Number(process.env.HOMEBASE_REAP_MS) || 60_000); // HOMEBASE_REAP_MS: tests/scenarios only
        setInterval(notice, Math.min(Number(process.env.HOMEBASE_REAP_MS) || 5000, 5000));
        tidy();
        setInterval(tidy, 5 * 60_000);
    }
    // With no page polling /api/sessions, the push watcher looks every 5s itself, and only while a device is subscribed.
    setInterval(async () => {
        if (Date.now() - watchedAt() < 5000 || !(await readSubs(DATA_DIR)).length) {
            return;
        }
        try {
            await watchSessions(DATA_DIR, await polledSessions());
        } catch (e) {
            console.error(`push: ${e.message}`);
        }
    }, 5000);
}
