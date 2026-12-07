#!/usr/bin/env node
// homebase-mcp: the typed tools a chat Homebase started uses instead of the `homebase` CLI and reply-text conventions. No dependencies.
// MCP over stdio: one JSON-RPC message per line. Wired into every chat by claudeLine's --mcp-config (server/tmux.mjs).
// The caller is its chat's tmux ($TMUX_PANE, as the CLI finds it), else $HOMEBASE_SESSION_ID (a stream helper has no tmux).
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { api as httpApi, callerTmux, readOut } from './homebase.mjs';

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const MR = str("The MR: its URL, !N on GitLab, #N on GitHub. Omit to keep the one set before; none: the chat's own row");

export const TOOLS = [
    { name: 'helper_start', description: 'Start a work helper in its own chat (and git worktree unless no_worktree). Returns its id.',
        inputSchema: { type: 'object', required: ['title', 'brief'], properties: {
            title: str('Verb + object, 2-5 words, names its row'), brief: str('The full brief: goal, files, checks, what not to touch, what to report'),
            model: str('sonnet (default) or opus'), base: str('git ref to branch from'), branch: str('branch name'), no_worktree: { type: 'boolean', description: 'Read-only work: no worktree' } } } },
    { name: 'helper_send', description: "Send a message to your helpers (a closed one re-opens). ids, or all: true for every running one.",
        inputSchema: { type: 'object', required: ['message'], properties: { ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' }, message: str('The message') } } },
    { name: 'helper_read', description: "A helper's state: status, topic, current step, open question, TLDR (or its whole last reply with full).",
        inputSchema: { type: 'object', required: ['id'], properties: { id: str('Helper id or its first 8 characters'), full: { type: 'boolean' } } } },
    { name: 'helper_stop', description: 'Stop a helper (after merging its branch, or when its report needs no follow-up).',
        inputSchema: { type: 'object', required: ['id'], properties: { id: str('Helper id'), keep_worktree: { type: 'boolean' } } } },
    { name: 'set_status', description: "Your row on the board: doing (what you do now, on which MR) or done. Use set_waiting when you wait on the user.",
        inputSchema: { type: 'object', required: ['phase'], properties: { phase: { type: 'string', enum: ['doing', 'done'] }, text: str('What you do now, a few words'), mr: MR } } },
    { name: 'set_waiting', description: 'You wait on the user: the question and its options (your pick first) show as the row and its buttons. Call it before ending the turn; the user\'s next message clears it.',
        inputSchema: { type: 'object', required: ['question'], properties: { question: str('The question, one sentence'), options: { type: 'array', items: { type: 'string' }, maxItems: 4, description: 'Up to 4 options, recommended first' }, mr: MR } } }
];

// The tools' work against the running Homebase. who: { parent: tmux } or { session: id }.
export function tools(who, api) {

    const q = o => new URLSearchParams(Object.entries({ ...o, ...who }).filter(([, v]) => v != null && v !== false).map(([k, v]) => [k, v === true ? '1' : v])).toString();
    const status = body => api(`/api/status?${q({})}`, { method: 'POST', body: JSON.stringify(body) });

    return {
        async helper_start({ title, brief, model, base, branch, no_worktree }) {
            const h = await api(`/api/helpers/start?${q({ title, model, base, branch, 'no-worktree': no_worktree })}`, { method: 'POST', body: brief });
            return `started ${h.id} (${h.title})${h.branch ? ` on ${h.branch} in ${h.cwd}` : ` in ${h.cwd}`}; Homebase tells you when its turn ends`;
        },
        async helper_send({ ids = [], all = false, message }) {
            const to = all ? (await api(`/api/helpers?${q({})}`)).filter(h => h.status !== 'closed').map(h => h.id) : ids;
            if (!to.length) {
                throw new Error(all ? 'no running helpers' : 'give ids or all: true');
            }
            const out = [];
            for (const id of to) {
                out.push(await api(`/api/helpers/send?${q({ id })}`, { method: 'POST', body: message }).then(() => `sent ${id.slice(0, 8)}`, e => `${id.slice(0, 8)}: not sent: ${e.message}`));
            }
            return out.join('\n');
        },
        helper_read: async ({ id, full }) => readOut(await api(`/api/helpers/${encodeURIComponent(id)}`), !!full),
        async helper_stop({ id, keep_worktree }) {
            const out = await api(`/api/helpers/stop?${q({ id, 'keep-worktree': keep_worktree })}`, { method: 'POST' });
            return `stopped ${out.id.slice(0, 8)}${out.worktree ? `; worktree ${out.worktree}; branch ${out.branch}` : ''}`;
        },
        async set_status({ phase, text = null, mr = null }) {
            if (!['doing', 'done'].includes(phase)) {
                throw new Error('phase is doing or done; use set_waiting when you wait on the user');
            }
            await status({ phase, mr, text });
            return `status: ${phase}`;
        },
        async set_waiting({ question, options = [], mr = null }) {
            await status({ phase: 'needs-you', mr, text: question, options });
            return 'waiting on the user: end your turn; their answer clears it';
        }
    };
}

const PROTOCOL = '2025-06-18';

// One JSON-RPC message in, its response out (null for a notification). Tool errors are results with isError, as MCP has it.
export async function handle(msg, impl) {

    const { id, method, params = {} } = msg ?? {};
    const reply = result => (id == null ? null : { jsonrpc: '2.0', id, result });
    const error = (code, message) => (id == null ? null : { jsonrpc: '2.0', id, error: { code, message } });

    if (method === 'initialize') {
        return reply({ protocolVersion: params.protocolVersion ?? PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'homebase', version: '1' } });
    }
    if (method === 'ping') {
        return reply({});
    }
    if (method === 'tools/list') {
        return reply({ tools: TOOLS });
    }
    if (method === 'tools/call') {
        const fn = impl[params.name];
        if (!fn) {
            return error(-32602, `unknown tool ${params.name}`);
        }
        try {
            return reply({ content: [{ type: 'text', text: await fn(params.arguments ?? {}) }] });
        } catch (e) {
            return reply({ content: [{ type: 'text', text: e.message }], isError: true });
        }
    }
    if (method?.startsWith('notifications/')) {
        return null;
    }

    return error(-32601, `method not found: ${method}`);
}

export function serve(input = process.stdin, output = process.stdout, env = process.env) {

    const tmux = callerTmux(env);
    const who = tmux ? { parent: tmux } : { session: env.HOMEBASE_SESSION_ID ?? null };
    const call = (path, opts = {}) => httpApi(path, { ...opts, env });
    const impl = tools(who, call);
    // tells Homebase this chat runs its MCP, at the start and with each call (a restarted Homebase forgets it)
    const hello = () => call(`/api/mcp?${new URLSearchParams(Object.entries(who).filter(([, v]) => v))}`, { method: 'POST' }).catch(() => {});
    const lines = createInterface({ input });
    lines.on('line', async line => {
        if (!line.trim()) {
            return;
        }
        let msg;
        try {
            msg = JSON.parse(line);
        } catch {
            output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })}\n`);
            return;
        }
        if (msg?.method === 'initialize' || msg?.method === 'tools/call') {
            hello();
        }
        const out = await handle(msg, impl);
        if (out) {
            output.write(`${JSON.stringify(out)}\n`);
        }
    });

    return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
    serve();
}
