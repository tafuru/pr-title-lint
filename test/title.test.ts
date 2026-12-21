import assert from "node:assert/strict";
import test from "node:test";
import { config, validate } from "../src/title.ts";

const lint = (title: string, inputs: Record<string, string> = {}) =>
	validate(title, config(inputs));
for (const title of [
	"feat: add support",
	"fix(ui.v2/foo-bar_a)!: use C#",
	"docs!: explain draft changes",
	"chore: update release notes",
]) {
	test(title, () => assert.deepEqual(lint(title), []));
}
for (const title of [
	"Feat: add",
	"custom: add",
	"fix(): add",
	"fix(A): add",
	"fix(a,b): add",
	"fix(a b): add",
	"fix(a)(b): add",
	"fix!!: add",
	"feat:",
	"fix:  extra",
	"fix: gap  here",
	"fix: gap ",
	"fix: Upper",
	"fix: end.",
	"fix: 🚀 ship",
	"fix: fix #23",
	"fix: closes (#12)",
	"fix: [WIP] code",
	"fix: draft: code",
	"fix: todo later",
	"fix: FIXME",
	"fix: add\ntext",
]) {
	test(`reject ${title}`, () => assert.ok(lint(title).length));
}
test("collect independent reasons", () =>
	assert.ok(lint("bad: Wrong #12.").length >= 4));
test("count code points", () => {
	assert.deepEqual(lint(`fix: a${"😀".repeat(66)}`), []);
	assert.match(lint(`fix: a${"😀".repeat(67)}`).join(), /73.*72.*1/);
});
test("overrides", () => {
	const options = {
		types: "add\nremove",
		scopes: "api\nui",
		"require-scope": "true",
		"description-case": "uppercase",
		"allow-trailing-period": "true",
		"max-length": "30",
		"forbidden-patterns": "^Temporary\\b",
	};
	assert.deepEqual(lint("add(ui)!: Change.", options), []);
	for (const title of [
		"add: Change",
		"add(db): Change",
		"fix(api): Change",
		"add(api): Temporary fix",
		"add(api): change",
	])
		assert.ok(lint(title, options).length);
	assert.deepEqual(lint("fix: 123", { "description-case": "any" }), []);
});
test("invalid settings fail", () => {
	for (const input of [
		{ "require-scope": "1" },
		{ "description-case": "lower" },
		{ "max-length": "0" },
		{ "forbidden-patterns": "[" },
		{ types: "Bad" },
		{ scopes: "a b" },
	])
		assert.throws(() => config(input));
});

test("default types and marker boundaries", () => {
	for (const type of "feat fix docs style refactor perf test build ci chore revert".split(
		" ",
	))
		assert.deepEqual(lint(`${type}: add tests`), []);
	for (const desc of [
		"drafting tools",
		"wipe data",
		"fixmehelper",
		"check TODO comments",
	])
		assert.deepEqual(lint(`fix: ${desc}`), []);
	for (const desc of [
		"[Draft] try",
		"WIP: try",
		"todo: try",
		"FIXME try",
		"🇯🇵 test",
		"🏽 test",
		"1️⃣ test",
	])
		assert.ok(lint(`fix: ${desc}`, { "description-case": "any" }).length);
});

test("preserve literal spaces in patterns", () => {
	assert.ok(lint("fix: add feature", { "forbidden-patterns": " " }).length);
	const input = { "forbidden-patterns": " test \r\n^temp" };
	assert.deepEqual(lint("fix: add latest coverage", input), []);
	assert.ok(lint("fix: add test coverage", input).length);
});
