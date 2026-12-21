import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

test("execute the packaged action against a paginated API", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "title-lint-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const event = join(dir, "event.json");
	await writeFile(event, '{"number":42}');
	let title = "fix: add tests";
	let warning = "";
	let deny = false;
	let actor = "github-actions[bot]";
	const calls: string[] = [];
	const server = createServer(async (req, res) => {
		assert.equal(req.headers.authorization, "Bearer fake-value");
		const path = req.url?.replace("/repos/owner/project", "");
		calls.push(`${req.method} ${path}`);
		if (path === "/pulls/42")
			return res.end(JSON.stringify({ title, user: { login: "alice" } }));
		if (path === "/issues/42/comments?per_page=100&page=1")
			return res.end(JSON.stringify(Array(100).fill({ user: null })));
		if (path === "/issues/42/comments?per_page=100&page=2")
			return res.end(
				JSON.stringify(
					warning
						? [
								{
									id: 987,
									body: warning,
									user: { login: "github-actions[bot]", type: "Bot" },
								},
							]
						: [],
				),
			);
		if (path === "/issues/42/comments" && req.method === "POST") {
			if (deny) {
				res.writeHead(403);
				return res.end("fake-value");
			}
			let data = "";
			for await (const chunk of req) data += chunk;
			warning = JSON.parse(data).body;
			return res.end(
				JSON.stringify({
					id: 987,
					user: { login: actor, type: "Bot" },
					body: warning,
				}),
			);
		}
		if (path === "/issues/comments/987" && req.method === "DELETE") {
			warning = "";
			res.writeHead(204);
			return res.end();
		}
		res.writeHead(404);
		res.end();
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(() => {
		server.close();
	});
	const addr = server.address();
	assert.ok(addr && typeof addr !== "string");
	const invoke = (inputs = {}) =>
		promisify(execFile)(process.execPath, ["dist/index.cjs"], {
			env: {
				GITHUB_EVENT_PATH: event,
				GITHUB_REPOSITORY: "owner/project",
				GITHUB_EVENT_NAME: "pull_request",
				GITHUB_API_URL: `http://127.0.0.1:${addr.port}`,
				"INPUT_GITHUB-TOKEN": "fake-value",
				...inputs,
			},
		});
	const execute = (inputs = {}) => invoke({ INPUT_COMMENT: "true", ...inputs });
	await assert.rejects(
		execute({ "INPUT_GITHUB-TOKEN": "marker-abc\nextra" }),
		(e: Error & { stdout: string; stderr: string }) =>
			e.stderr.includes("Invalid github-token") &&
			!/marker-abc/.test(e.stdout + e.stderr),
	);
	await invoke();
	assert.deepEqual(calls, ["GET /pulls/42"]);
	await assert.rejects(invoke({ "INPUT_MAX-LENGTH": "5" }), /exceeds 5/);
	assert.deepEqual(calls, ["GET /pulls/42", "GET /pulls/42"]);
	title = "fix: Bad @alice";
	await assert.rejects(execute(), /lowercase/);
	assert.match(warning, /lowercase/);
	assert.doesNotMatch(warning, /@alice/);
	await assert.rejects(execute(), /lowercase/);
	assert.equal(calls.filter((c) => c.startsWith("POST")).length, 1);
	title = "fix: add tests";
	await execute({ "INPUT_COMMENT-ON-SUCCESS": "never" });
	assert.equal(warning, "");
	await execute({ "INPUT_COMMENT-ON-SUCCESS": "on-recovery" });
	assert.equal(warning, "");
	await execute();
	assert.match(warning, /validation passed/);
	const writes = () => calls.filter((x) => !x.startsWith("GET "));
	const before = writes();
	title = "docs: update guide";
	await execute();
	assert.deepEqual(writes(), before);
	await execute({ "INPUT_COMMENT-ON-SUCCESS": "never" });
	assert.equal(warning, "");
	assert.ok(calls.includes("DELETE /issues/comments/987"));
	title = "bad";
	actor = "other[bot]";
	for (let i = 0; i < 2; i++) {
		await assert.rejects(execute(), /built-in/);
		assert.equal(warning, "");
	}
	deny = true;
	await assert.rejects(
		execute(),
		(error: Error) =>
			/403/.test(error.message) && !error.message.includes("fake-value"),
	);
});

test("permission fallback preserves title checks and summaries", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "lint-summary-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const event = join(dir, "event.json"),
		summary = join(dir, "summary.md");
	await writeFile(event, '{"number":42}');
	let title = "fix: add tests";
	let blocked = "POST";
	let editOnDenial = "";
	let message = "Resource not accessible by integration";
	let actor = "dependabot[bot]";
	const requests: string[] = [];
	const server = createServer((req, res) => {
		const pull = req.url?.endsWith("/pulls/42");
		const method = pull ? "pull" : (req.method ?? "");
		requests.push(method);
		if (method === blocked) {
			if (editOnDenial) title = editOnDenial;
			res.writeHead(403);
			return res.end(JSON.stringify({ message, secret: "do-not-print" }));
		}
		if (pull) return res.end(JSON.stringify({ title, user: { login: actor } }));
		if (method === "GET")
			return res.end(
				JSON.stringify(
					blocked === "DELETE"
						? [
								{
									id: 123,
									user: { login: "github-actions[bot]", type: "Bot" },
									body: "<!-- pr-title-lint:v1:success -->\nprevious",
								},
							]
						: [],
				),
			);
		res.writeHead(500);
		res.end();
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(() => {
		server.close();
	});
	const addr = server.address();
	assert.ok(addr && typeof addr !== "string");
	const { port } = addr;
	async function execute(inputs = {}) {
		const commentInputs = { INPUT_COMMENT: "true", ...inputs };
		await writeFile(summary, "");
		return promisify(execFile)(process.execPath, ["dist/index.cjs"], {
			env: {
				GITHUB_EVENT_PATH: event,
				GITHUB_EVENT_NAME: "pull_request",
				GITHUB_REPOSITORY: "owner/project",
				GITHUB_API_URL: `http://127.0.0.1:${port}`,
				GITHUB_STEP_SUMMARY: summary,
				"INPUT_GITHUB-TOKEN": "fake-value",
				...commentInputs,
			},
		});
	}
	const output = () => readFile(summary, "utf8");
	await execute();
	assert.match(await output(), /validation passed/);
	assert.match(await output(), /permission/i);
	assert.doesNotMatch(await output(), /do-not-print/);
	actor = "alice";
	editOnDenial = "fix: Bad @someone";
	await assert.rejects(execute(), /lowercase/);
	assert.match(await output(), /lowercase/);
	assert.match(await output(), /Examples/);
	assert.doesNotMatch(await output(), /@someone|do-not-print/);
	editOnDenial = "";
	blocked = "GET";
	title = "fix: add tests";
	await execute();
	assert.match(await output(), /permission/i);
	blocked = "DELETE";
	await execute({ "INPUT_COMMENT-ON-SUCCESS": "never" });
	assert.match(await output(), /permission/i);
	requests.length = 0;
	await execute({ INPUT_COMMENT: "false" });
	assert.deepEqual(requests, ["pull"]);
	assert.match(await output(), /validation passed/);
	await execute({ "INPUT_IGNORED-AUTHORS": "alice" });
	assert.match(await output(), /skipped/i);
	blocked = "pull";
	await assert.rejects(execute(), /403/);
	blocked = "POST";
	message = "API rate limit exceeded";
	await assert.rejects(execute(), /403/);
	await assert.rejects(
		execute({ GITHUB_EVENT_NAME: "pull_request_target" }),
		/Expected a pull_request/,
	);
});
