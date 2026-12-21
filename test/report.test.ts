import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/report.ts";
import { config } from "../src/title.ts";

function fixture() {
	const comments: {
		id: number;
		body: string;
		user: { login: string; type: string };
	}[] = [];
	const events: string[] = [];
	const pr = { title: "oops", user: { login: "alice" } };
	let id = 0;
	const api = {
		async current() {
			return structuredClone(pr);
		},
		async comments(accept: (c: (typeof comments)[number]) => boolean) {
			return comments.filter(accept);
		},
		async post(body: string) {
			events.push("post");
			comments.push({
				id: ++id,
				body,
				user: { login: "github-actions[bot]", type: "Bot" },
			});
		},
		async remove(n: number) {
			events.push(`delete ${n}`);
			comments.splice(
				comments.findIndex((c) => c.id === n),
				1,
			);
		},
	};
	return { comments, events, pr, api, check: () => run(api, config({})) };
}
test("replace a warning only for a new title and clear on success", async () => {
	const { comments, events, pr, check } = fixture();
	assert.ok((await check()).length);
	assert.match(comments[0]?.body ?? "", /fix: add tests/);
	await check();
	pr.title = "oops again";
	await check();
	assert.deepEqual(events, ["post", "post", "delete 1"]);
	pr.title = "fix: handle retries";
	assert.deepEqual(await check(), []);
	assert.deepEqual(events, ["post", "post", "delete 1", "delete 2"]);
});
test("preserve unrelated comments and copied markers", async () => {
	const { comments, pr, check } = fixture();
	await check();
	assert.ok(comments[0]);
	comments[0].user = { login: "other[bot]", type: "Bot" };
	comments.push({
		id: 2,
		body: "hello",
		user: { login: "github-actions[bot]", type: "Bot" },
	});
	pr.title = "fix: update";
	await check();
	assert.equal(comments.length, 2);
});
test("failed creation preserves previous warning", async () => {
	const { api, pr, events, check } = fixture();
	await check();
	api.post = async () => {
		throw Error("offline");
	};
	pr.title = "bad";
	await assert.rejects(check, /offline/);
	assert.deepEqual(events, ["post"]);
});
test("ignored author succeeds and disabled commenting never lists comments", async () => {
	const { api, events } = fixture();
	api.comments = async () => {
		throw Error("unexpected request");
	};
	assert.deepEqual(
		await run(api, config({ "ignored-authors": "bob\nalice" })),
		[],
	);
	assert.ok((await run(api, config({ comment: "false" }))).length);
	assert.deepEqual(events, []);
});
test("recheck current title before publishing and never quote untrusted input", async () => {
	const { api, pr, comments, check } = fixture();
	api.comments = async () => {
		pr.title = "fix: Upper @someone <img>";
		return [];
	};
	await check();
	assert.ok(comments[0]);
	assert.match(comments[0].body, /lowercase/);
	assert.doesNotMatch(comments[0].body, /someone|img/);
	pr.title = "fix: update";
	api.comments = async () => {
		pr.title = "fix: update";
		return comments.slice();
	};
	await check();
	assert.equal(comments.length, 0);
});

test("recover duplicate warnings after an interrupted cleanup", async () => {
	const { check, comments, events } = fixture();
	await check();
	assert.ok(comments[0]);
	comments.push({ ...comments[0], id: 2 });
	await check();
	assert.deepEqual(events, ["post", "delete 1"]);
	assert.equal(comments[0]?.id, 2);
});

for (const back of [true, false])
	test(`recover failed deletion, return to original title: ${back}`, async () => {
		const { events, pr, check, api, comments } = fixture();
		await check();
		const original = pr.title;
		pr.title = "other";
		const remove = api.remove;
		api.remove = async () => {
			throw Error("interrupted");
		};
		await assert.rejects(check, /interrupted/);
		api.remove = remove;
		if (back) pr.title = original;
		await check();
		assert.equal(events.filter((x) => x === "post").length, back ? 3 : 2);
		assert.equal(comments.length, 1);
	});
test("offer examples that satisfy the active rules or show syntax only", async () => {
	const { comments, api } = fixture();
	await run(api, config({ "max-length": "20", "forbidden-patterns": "^add" }));
	assert.ok(comments[0]);
	const examples = comments[0].body.split("~~~text\n")[1]?.split("\n~~~")[0];
	assert.ok(examples);
	for (const line of examples.split("\n")) {
		assert.ok(line.length <= 20);
		assert.doesNotMatch(line, /: add/);
	}
	await run(api, config({ "max-length": "1" }));
	assert.doesNotMatch(comments[0].body, /~~~text/);
	assert.match(comments[0].body, /Format:/);
});

test("use a short allowed type and scope for tight limits", async () => {
	const { comments, api, pr } = fixture();
	pr.title = "fix: Retry";
	await run(api, config({ "max-length": "10" }));
	assert.match(comments[0]?.body ?? "", /fix: retry/);
	await run(
		api,
		config({
			"max-length": "13",
			"require-scope": "true",
			scopes: "backend\nx",
		}),
	);
	assert.match(comments[0]?.body ?? "", /fix\(x\): retry/);
});
