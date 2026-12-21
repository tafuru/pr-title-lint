# PR Title Lint

Check pull request titles against Conventional Commits in one job. The action
reports the result in the job summary. PR comments are off by default.
Invalid titles fail the check with reasons and suggested fixes. The action
never changes the title.

- `fix(api): retry timed-out requests`
- `feat!: remove legacy flags`

## Set up

Save this workflow as `.github/workflows/pr-title.yml`. Replace `FULL_COMMIT_SHA`
with a reviewed 40-character commit SHA containing the built action. The job
needs no checkout, dependency installation, or build.

```yaml
name: PR title
on:
  pull_request:
    types: [opened, edited, reopened, synchronize]

permissions: {}

jobs:
  validate:
    name: Validate PR title
    concurrency:
      group: pr-title-validate-${{ github.event.pull_request.number }}
      cancel-in-progress: false
    runs-on: ubuntu-latest
    permissions:
      pull-requests: read
    steps:
      - uses: tafuru/pr-title-lint@FULL_COMMIT_SHA
        with:
          comment: 'false'
```

Once a [release](https://github.com/tafuru/pr-title-lint/releases) is available,
we recommend using its full tag (for example, `@v1.0.0`) in place of the SHA.
Use a major tag such as `@v1` to follow compatible releases automatically
unless a workflow lockfile pins the action. See the [release policy](docs/releases.md).

When upgrading from the two-job setup, replace the entire workflow. Remove the
`pull_request_target` trigger and the separate feedback job. This version only
accepts `pull_request` events. If you previously relied on automatic comments,
the new default leaves existing comments untouched.

After the first run, require **Validate PR title** in the target branch ruleset.
GitHub evaluates [required checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/troubleshooting-required-status-checks)
on commits. A title edit can take time to trigger a new result on the same commit.

## Optional PR comments

The default job needs only read access and never lists, posts, edits, or
deletes comments. For a repository where you trust everyone who can push
branches, you can opt in by setting `comment: 'true'` and granting
`pull-requests: write` to the validation job only. Use the built-in token.

A [pull request can change its own workflow](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target).
A contributor who can push to the repository can change what runs with that
token. Pinning the action does not prevent workflow edits. Keep the read-only
setup if this risk is unacceptable. Do not check out or run PR code in a job
with write access.

Fork and Dependabot PRs often receive a read-only token. If GitHub denies
comment access, the action checks the latest title again without comments.
The job summary shows the result and notes that existing comments may be stale.
No extra token or event policy is needed.

## Rules and inputs

Use `type(scope)!: description`. The scope and breaking change marker are optional.
Use one ASCII space after the colon, single spaces between words, and no outer
whitespace. Prefer a short imperative phrase in English. The action checks the
initial character, leaving grammar and meaning to reviewers.

Configure inputs under `with` on the action step. Lists use one entry per line.

| Input | Default | Behavior |
| --- | --- | --- |
| `types` | `feat fix docs style refactor perf test build ci chore revert` | Replace the allowed types with a list of lowercase words. |
| `scopes` | Unrestricted | Limit the single scope to listed values. Use lowercase ASCII letters, digits, or `- _ / .`. |
| `require-scope` | `false` | Require a scope. |
| `description-case` | `lowercase` | Require an initial ASCII lowercase or uppercase letter, or use `any` to skip the letter check. |
| `allow-trailing-period` | `false` | Allow a final period. |
| `max-length` | `72` | Limit the whole title in Unicode code points. Use a positive integer. |
| `forbidden-patterns` | None | Reject additional matches in the description using [RE2 syntax](https://github.com/google/re2/wiki/Syntax), one pattern per line. Spaces in each pattern are significant. |
| `ignored-authors` | None | Skip exact author logins, including bots such as `dependabot[bot]`. |
| `comment` | `false` | Set to `true` to manage PR comments. |
| `comment-on-success` | `always` | Only applies when comments are enabled. |
| `github-token` | `github.token` | Use the built-in token for comment ownership and cleanup. |

Descriptions cannot start with emoji or task markers such as `WIP`, `[Draft]`,
`TODO`, or `FIXME`, regardless of case. Keep references such as `#123` in the PR
body. A PR number appended during squash merge falls outside the title limit.

## Success comments

When `comment` is enabled, set `comment-on-success` to control success messages.

| Value | When the title passes |
| --- | --- |
| `always` (default) | Post a success comment even if the first title passes. |
| `on-recovery` | Post a success comment only when replacing an existing warning from this action. |
| `never` | Remove any managed comment and stay silent. Use this for warnings only. |

If the title still passes after an edit or push, the action keeps the existing
success comment unchanged in both `always` and `on-recovery` modes. If the
title becomes invalid, a warning replaces the success comment. Editing an
invalid title to another invalid title posts a fresh warning. An unchanged
warning stays in place on pushes and unrelated edits.

The action posts a replacement before deleting the previous comment. It only
manages comments marked by this action and posted by `github-actions[bot]`.
Use the built-in token for comments. If a new post returns another identity,
the action attempts to remove that post and fails. Custom tokens are supported
only with `comment: false`. The fallback applies only to recognized comment
permission errors. Invalid settings, failed PR reads, rate limits, and other
API errors fail the step.

## Development

Use Node.js 24. Run `npm ci --ignore-scripts` and `npm run check` to type-check,
lint, rebuild, and test. Commit the generated `dist/` files with source changes.
The packaged action tests use a local HTTP server.

When changing action versions in `.github/workflows/ci.yml`, run
[`gh actions-lock`](https://github.com/github/gh-actions-lock) with
`gh actions-lock .github/workflows/ci.yml`. Review the resolved commits and
commit `.github/workflows/actions.lock` with the workflow. The PR title
workflow pins this action directly by commit SHA.
