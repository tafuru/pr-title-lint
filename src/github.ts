import {
	type Client,
	type Comment,
	isActionsBot,
	type Pull,
} from "./report.ts";

export function github(
	url: string,
	repo: string,
	number: number,
	token: string,
): Client {
	if (!token) throw Error("Missing github-token");
	if (!/^[!-~]+$/.test(token)) throw Error("Invalid github-token");
	if (
		!/^[\w.-]+\/[\w.-]+$/.test(repo) ||
		!Number.isSafeInteger(number) ||
		number < 1
	)
		throw Error("Invalid GitHub event context");
	const base = `${url}/repos/${repo}`;
	const thread = `/issues/${number}/comments`;
	async function request(path: string, method = "GET", body?: string) {
		const response = await fetch(base + path, {
			method,
			redirect: "error",
			signal: AbortSignal.timeout(15000),
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/vnd.github+json",
				"Content-Type": "application/json",
				"User-Agent": "pr-title-lint",
			},
			body: body === undefined ? undefined : JSON.stringify({ body }),
		});
		if (!response.ok)
			throw Error(
				`GitHub API ${method} ${path} failed (HTTP ${response.status}). Check token permissions and API limits.`,
			);
		return response;
	}
	return {
		async current() {
			return (await (await request(`/pulls/${number}`)).json()) as Pull;
		},
		async comments(accept) {
			const all: Comment[] = [];
			for (let page = 1; ; page++) {
				const batch = (await (
					await request(`${thread}?per_page=100&page=${page}`)
				).json()) as Comment[];
				all.push(...batch.filter(accept));
				if (batch.length < 100) return all;
			}
		},
		async post(body) {
			const created = (await (
				await request(thread, "POST", body)
			).json()) as Comment;
			// Roll back only this POST if the token cannot own managed comments.
			if (!isActionsBot(created)) {
				await request(`/issues/comments/${created.id}`, "DELETE");
				throw Error("Commenting requires the built-in GitHub Actions token.");
			}
		},
		async remove(id) {
			await request(`/issues/comments/${id}`, "DELETE");
		},
	};
}
