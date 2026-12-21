import { createHash } from "node:crypto";
import { type Rules, validate } from "./title.ts";

export interface Comment {
	id: number;
	body: string;
	user: { login: string; type: string } | null;
}
export interface Pull {
	title: string;
	user: { login: string };
}
export interface Client {
	current(): Promise<Pull>;
	comments(accept: (comment: Comment) => boolean): Promise<Comment[]>;
	post(body: string): Promise<void>;
	remove(id: number): Promise<void>;
}

function shortest(values: string[]) {
	return values.reduce((best, value) =>
		value.length < best.length ? value : best,
	);
}
function warning(errors: string[], rules: Rules) {
	const compactType = shortest(rules.types);
	const preferredType = rules.types.includes("fix") ? "fix" : compactType;
	const scope = `(${rules.scopes.length ? shortest(rules.scopes) : "api"})`;
	const compactScope = rules.scopes.length ? scope : "(x)";
	const examples: string[] = [];
	for (const [type, suffix, description] of [
		[preferredType, rules.scopeRequired ? scope : "", "add tests"],
		[preferredType, `${scope}!`, "remove legacy flags"],
		[preferredType, rules.scopeRequired ? compactScope : "", "retry"],
		[compactType, rules.scopeRequired ? compactScope : "", "log"],
	] as const) {
		const text =
			rules.casing === "uppercase"
				? description.charAt(0).toUpperCase() + description.slice(1)
				: description;
		const candidate = `${type}${suffix}: ${text}`;
		if (!validate(candidate, rules).length) examples.push(candidate);
		if (examples.length === 2) break;
	}
	return [
		"### Please revise the PR title",
		"",
		...errors.map((x) => `- ${x}`),
		"",
		"Edit the title to run the check again.",
		...(examples.length
			? ["", "Examples:", "", "~~~text", ...examples, "~~~"]
			: [
					"",
					"Format: `type(scope)!: description`. The breaking change marker is optional.",
				]),
	].join("\n");
}
export function isActionsBot(c: Comment) {
	return c.user?.type === "Bot" && c.user.login === "github-actions[bot]";
}
const successMarker = "<!-- pr-title-lint:v1:success -->\n";
const successSummary =
	"### ✅ PR title validation passed\n\nThe title follows the configured rules.";

function result(title: string, rules: Rules) {
	const errors = validate(title, rules);
	return {
		errors,
		summary: errors.length ? warning(errors, rules) : successSummary,
	};
}

export async function run(api: Client, rules: Rules) {
	const initial = await api.current();
	if (rules.ignored.includes(initial.user.login))
		return {
			errors: [],
			summary:
				"### PR title validation skipped\n\nThe author is on the ignore list.",
		};
	if (!rules.comment) return result(initial.title, rules);

	// Collect all pages before deleting anything so page offsets stay stable.
	const owned = await api.comments(
		(c) =>
			isActionsBot(c) &&
			(c.body?.startsWith(successMarker) ||
				/^<!-- pr-title-lint:v1:[a-f0-9]{64} -->\n/.test(c.body)),
	);
	const { title } = await api.current();
	const { errors, summary } = result(title, rules);
	const latest = owned.at(-1);
	let body: string | undefined;
	if (errors.length) {
		const hash = createHash("sha256").update(title).digest("hex");
		body = `<!-- pr-title-lint:v1:${hash} -->\n${summary}`;
	} else if (rules.commentOnSuccess !== "never") {
		// A passing edit keeps the same comment, even if its wording has changed.
		if (latest?.body.startsWith(successMarker)) body = latest.body;
		else if (latest || rules.commentOnSuccess === "always")
			body = successMarker + summary;
	}
	const keep = latest?.body === body ? latest : undefined;
	if (body && !keep) await api.post(body);
	for (const comment of owned)
		if (comment !== keep) await api.remove(comment.id);
	return { errors, summary };
}
