import { RE2JS } from "re2js";

const defaults =
	"feat fix docs style refactor perf test build ci chore revert".split(" ");
const scopePattern = /^[a-z0-9_./-]+$/;

export function config(input: Record<string, string | undefined>) {
	const get = (key: string) => input[key]?.trim() || "";
	const list = (key: string) =>
		get(key)
			.split("\n")
			.map((x) => x.trim())
			.filter(Boolean);
	function flag(key: string, fallback = false) {
		const value = get(key);
		if (!value) return fallback;
		if (value !== "true" && value !== "false")
			throw Error(`Expected true or false for ${key}`);
		return value === "true";
	}
	const types = get("types") ? list("types") : defaults;
	const scopes = list("scopes");
	if (types.some((x) => !/^([a-z]+)$/.test(x))) throw Error("Invalid types");
	if (scopes.some((x) => !scopePattern.test(x))) throw Error("Invalid scopes");
	const limit = get("max-length") || "72";
	if (!/^[1-9]\d*$/.test(limit) || !Number.isSafeInteger(Number(limit)))
		throw Error("Invalid max-length");
	const casing = get("description-case") || "lowercase";
	if (!["lowercase", "uppercase", "any"].includes(casing))
		throw Error("Invalid description-case");
	const commentOnSuccess = get("comment-on-success") || "always";
	if (!["always", "on-recovery", "never"].includes(commentOnSuccess))
		throw Error(
			"Expected always, on-recovery, or never for comment-on-success",
		);
	const patterns = (input["forbidden-patterns"] ?? "")
		.split(/\r?\n/)
		.filter((line) => line.length > 0)
		.map((p, i) => {
			try {
				return RE2JS.compile(p);
			} catch {
				throw Error(`Invalid forbidden-patterns entry ${i + 1}`);
			}
		});
	return {
		types,
		scopes,
		patterns,
		casing,
		max: Number(limit),
		scopeRequired: flag("require-scope"),
		period: flag("allow-trailing-period"),
		comment: flag("comment", true),
		commentOnSuccess,
		ignored: list("ignored-authors"),
	};
}
export type Rules = ReturnType<typeof config>;

export function validate(title: string, r: Rules): string[] {
	const errors: string[] = [];
	const size = Array.from(title).length;
	if (size > r.max)
		errors.push(
			`Title length ${size} exceeds ${r.max} by ${size - r.max} code points.`,
		);
	if (/#\d+/.test(title))
		errors.push("Move issue and PR numbers to the PR body.");
	if (/[^\S ]| {2}|^ | $/u.test(title))
		errors.push(
			"Use single ASCII spaces with no leading or trailing whitespace.",
		);
	const colon = title.indexOf(":");
	const prefix = title.slice(0, colon);
	const match = /^([^()!\s:]+)(?:\(([^()]*)\))?!?$/.exec(prefix);
	if (colon < 1 || !match)
		errors.push(
			"Use type(scope)!: description with an optional ! directly before the colon.",
		);
	else {
		const type = match[1] ?? "";
		const scope = match[2];
		if (!r.types.includes(type))
			errors.push(`Choose a type from ${r.types.join(", ")}.`);
		if (scope === undefined) {
			if (r.scopeRequired) errors.push("Include a scope in parentheses.");
		} else if (!scopePattern.test(scope))
			errors.push(
				"Use one scope with lowercase letters, digits, hyphens, underscores, slashes or dots.",
			);
		else if (r.scopes.length && !r.scopes.includes(scope))
			errors.push(`Choose a scope from ${r.scopes.join(", ")}.`);
	}
	if (colon < 0) return errors;
	const tail = title.slice(colon + 1);
	if (!/^ [^\s]/u.test(tail))
		errors.push("Follow the colon with one space and a description.");
	const desc = tail.trim();
	if (!desc) return errors;
	if (/^\[?(?:wip|draft|todo|fixme)\b/i.test(desc))
		errors.push("Remove the task marker at the start of the description.");
	if (
		/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)/u.test(
			desc,
		)
	)
		errors.push("Remove the leading emoji.");
	if (
		(r.casing === "lowercase" && !/^[a-z]/.test(desc)) ||
		(r.casing === "uppercase" && !/^[A-Z]/.test(desc))
	)
		errors.push(`Start the description with a ${r.casing} English letter.`);
	if (!r.period && desc.endsWith("."))
		errors.push("Remove the trailing period.");
	r.patterns.forEach((pattern, i) => {
		if (pattern.matcher(desc).find())
			errors.push(`Remove text matching forbidden pattern ${i + 1}.`);
	});
	return errors;
}
