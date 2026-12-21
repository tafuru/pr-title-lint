import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
	const execute = (inputs = {}) =>
		promisify(execFile)(process.execPath, ["dist/index.cjs"], {
			env: {
				GITHUB_EVENT_PATH: event,
				GITHUB_REPOSITORY: "owner/project",
				GITHUB_EVENT_NAME: "pull_request_target",
				GITHUB_API_URL: `http://127.0.0.1:${addr.port}`,
				"INPUT_GITHUB-TOKEN": "fake-value",
				...inputs,
			},
		});
	const readOnly = {
		GITHUB_EVENT_NAME: "pull_request",
		INPUT_COMMENT: "false",
	};
	await assert.rejects(
		execute({ "INPUT_GITHUB-TOKEN": "marker-abc\nextra" }),
		(e: Error & { stdout: string; stderr: string }) =>
			e.stderr.includes("Invalid github-token") &&
			!/marker-abc/.test(e.stdout + e.stderr),
	);
	await execute(readOnly);
	assert.deepEqual(calls, ["GET /pulls/42"]);
	await assert.rejects(
		execute({ "INPUT_MAX-LENGTH": "5", ...readOnly }),
		/exceeds 5/,
	);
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
