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
function warning(title: string, errors: string[], rules: Rules) {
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
	const hash = createHash("sha256").update(title).digest("hex");
	return [
		`<!-- pr-title-lint:v1:${hash} -->`,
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
export async function run(api: Client, rules: Rules) {
	const initial = await api.current();
	if (rules.ignored.includes(initial.user.login)) return [];
	if (!rules.comment) return validate(initial.title, rules);

	// Collect all pages before deleting anything so page offsets stay stable.
	const owned = await api.comments(
		(c) =>
			isActionsBot(c) &&
			/^<!-- pr-title-lint:v1:[a-f0-9]{64} -->\n/.test(c.body),
	);
	const { title } = await api.current();
	const errors = validate(title, rules);
	const body = errors.length ? warning(title, errors, rules) : undefined;
	const latest = owned.at(-1);
	const keep = latest?.body === body ? latest : undefined;
	if (body && !keep) await api.post(body);
	for (const comment of owned)
		if (comment !== keep) await api.remove(comment.id);
	return errors;
}
