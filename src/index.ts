import { appendFileSync, readFileSync } from "node:fs";

import { CommentPermissionError, github } from "./github.ts";
import { run } from "./report.ts";
import { config } from "./title.ts";

async function main() {
	const env = process.env;
	if (env.GITHUB_EVENT_NAME !== "pull_request")
		throw Error("Expected a pull_request event.");
	const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? "", "utf8"));
	const inputs = [
		"types",
		"scopes",
		"require-scope",
		"description-case",
		"max-length",
		"allow-trailing-period",
		"forbidden-patterns",
		"ignored-authors",
		"comment",
		"comment-on-success",
	];
	const rules = config(
		Object.fromEntries(
			inputs.map((key) => [key, env[`INPUT_${key.toUpperCase()}`]]),
		),
	);
	const api = github(
		env.GITHUB_API_URL ?? "https://api.github.com",
		env.GITHUB_REPOSITORY ?? "",
		event.number,
		env["INPUT_GITHUB-TOKEN"] ?? "",
	);
	const { errors, summary } = await run(api, rules).catch(async (error) => {
		if (!(error instanceof CommentPermissionError)) throw error;
		console.warn(error.message);
		// A denied write may follow a title edit. Check the latest title without retrying writes.
		const latest = await run(api, { ...rules, comment: false });
		return {
			...latest,
			summary: `${latest.summary}\n\n${error.message} Existing comments may be out of date.`,
		};
	});
	if (env.GITHUB_STEP_SUMMARY)
		appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);

	if (errors.length) throw Error(errors.join("\n"));
}
main().catch((error) => {
	const message =
		error instanceof Error ? error.message : "PR title check failed.";
	for (const line of message.split(/\r?\n/))
		console.error(`PR title lint: ${line}`);
	process.exitCode = 1;
});
