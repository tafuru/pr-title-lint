import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../src/report.ts";
import { config } from "../src/title.ts";

function commentConfig(inputs: Record<string, string>) {
	return config({ comment: "true", ...inputs });
}

function fixture(inputs: Record<string, string> = {}) {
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
	return {
		comments,
		events,
		pr,
		api,
		check: async () => (await run(api, commentConfig(inputs))).errors,
	};
}
test("with never, replace changed warnings and clear them on success", async () => {
	const { comments, events, pr, check } = fixture({
		"comment-on-success": "never",
	});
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
	const { comments, pr, check } = fixture({ "comment-on-success": "never" });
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
		(await run(api, commentConfig({ "ignored-authors": "bob\nalice" }))).errors,
		[],
	);
	assert.ok(
		(await run(api, commentConfig({ comment: "false" }))).errors.length,
	);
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
	assert.equal(comments.length, 1);
	assert.match(comments[0].body, /validation passed/);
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
	await run(
		api,
		commentConfig({ "max-length": "20", "forbidden-patterns": "^add" }),
	);
	assert.ok(comments[0]);
	const examples = comments[0].body.split("~~~text\n")[1]?.split("\n~~~")[0];
	assert.ok(examples);
	for (const line of examples.split("\n")) {
		assert.ok(line.length <= 20);
		assert.doesNotMatch(line, /: add/);
	}
	await run(api, commentConfig({ "max-length": "1" }));
	assert.doesNotMatch(comments[0].body, /~~~text/);
	assert.match(comments[0].body, /Format:/);
});

test("use a short allowed type and scope for tight limits", async () => {
	const { comments, api, pr } = fixture();
	pr.title = "fix: Retry";
	await run(api, commentConfig({ "max-length": "10" }));
	assert.match(comments[0]?.body ?? "", /fix: retry/);
	await run(
		api,
		commentConfig({
			"max-length": "13",
			"require-scope": "true",
			scopes: "backend\nx",
		}),
	);
	assert.match(comments[0]?.body ?? "", /fix\(x\): retry/);
});

test("keep the original success comment across passing edits when enabled", async () => {
	const { check, pr, comments, events } = fixture();
	pr.title = "fix: handle @alice";
	assert.deepEqual(await check(), []);
	const first = comments[0];
	assert.ok(first);
	assert.match(first.body, /PR title validation passed/);
	assert.doesNotMatch(first.body, /@alice/);
	await check();
	pr.title = "docs: update guide";
	await check();
	assert.deepEqual(events, ["post"]);
	assert.equal(comments[0], first);
	pr.title = "invalid";
	assert.ok((await check()).length);
	assert.deepEqual(events, ["post", "post", "delete 1"]);
	assert.match(comments[0].body, /Please revise/);
	pr.title = "fix: resolve errors";
	await check();
	assert.deepEqual(events.slice(-2), ["post", "delete 2"]);
	assert.equal(comments.length, 1);
	assert.match(comments[0].body, /validation passed/);
});

test("on-recovery waits for a managed warning and retains the success", async () => {
	const { api, pr, events, comments } = fixture();
	const check = () =>
		run(api, commentConfig({ "comment-on-success": "on-recovery" }));
	pr.title = "fix: add tests";
	await check();
	assert.deepEqual(events, []);
	pr.title = "wrong";
	await check();
	pr.title = "fix: add tests";
	await check();
	pr.title = "feat: add support";
	await check();
	assert.deepEqual(events, ["post", "post", "delete 1"]);
	assert.match(comments[0]?.body ?? "", /validation passed/);
	await run(
		api,
		commentConfig({ comment: "false", "comment-on-success": "never" }),
	);
	assert.equal(events.length, 3);
	await run(api, commentConfig({ "comment-on-success": "never" }));
	assert.deepEqual(events.slice(3), ["delete 2"]);
});
test("recovery retries cleanup without reposting success", async () => {
	const { api, pr, events, comments } = fixture();
	const check = () =>
		run(api, commentConfig({ "comment-on-success": "on-recovery" }));
	await check();
	pr.title = "feat: add support";
	const remove = api.remove;
	api.remove = async () => {
		throw Error("interrupted");
	};
	await assert.rejects(check, /interrupted/);
	api.remove = remove;
	await check();
	assert.deepEqual(events, ["post", "post", "delete 1"]);
	assert.equal(comments.length, 1);
});
test("reject unsupported success policies", () => {
	assert.throws(
		() => commentConfig({ "comment-on-success": "sometimes" }),
		/comment-on-success/,
	);
});

test("ignore a copied success marker from a different author", async () => {
	const { check, pr, comments, events } = fixture();
	pr.title = "docs: update examples";
	await check();
	const copy = comments[0];
	assert.ok(copy);
	copy.user = { login: "alice", type: "User" };
	await check();
	assert.deepEqual(events, ["post", "post"]);
	pr.title = "incorrect";
	await check();
	assert.equal(comments[0], copy);
	assert.deepEqual(events, ["post", "post", "post", "delete 2"]);
});
test("failed success post leaves the warning available for recovery", async () => {
	const { api, pr, events, comments } = fixture();
	const check = () =>
		run(api, commentConfig({ "comment-on-success": "on-recovery" }));
	await check();
	pr.title = "docs: update guide";
	const post = api.post;
	api.post = async () => {
		throw Error("offline");
	};
	await assert.rejects(check, /offline/);
	assert.deepEqual(events, ["post"]);
	api.post = post;
	await check();
	assert.deepEqual(events, ["post", "post", "delete 1"]);
	assert.match(comments[0]?.body ?? "", /validation passed/);
});

test("default validation never accesses comments, even with a success policy", async () => {
	const { api, pr, events } = fixture();
	api.comments = async () => {
		throw Error("unexpected comment access");
	};
	for (const rules of [
		config({}),
		config({ "comment-on-success": "always" }),
	]) {
		pr.title = "fix: add tests";
		const pass = await run(api, rules);
		assert.deepEqual(pass.errors, []);
		assert.match(pass.summary, /validation passed/);
		pr.title = "fix: Bad";
		const fail = await run(api, rules);
		assert.ok(fail.errors.length);
		assert.match(fail.summary, /lowercase/);
		assert.match(fail.summary, /Examples/);
	}
	assert.deepEqual(events, []);
});
