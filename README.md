# PR Title Lint

Check pull request titles against Conventional Commits in one job. The action
reports the result in the job summary and, when permitted, in a PR comment.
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
      pull-requests: write
    steps:
      - uses: tafuru/pr-title-lint@FULL_COMMIT_SHA
```

When upgrading from the two-job setup, replace the entire workflow. Remove the
`pull_request_target` trigger and the separate feedback job. This version only
accepts `pull_request` events. Keep the write permission scoped to this job and
do not run pull request code in it.

After the first run, require **Validate PR title** in the target branch ruleset.
GitHub evaluates [required checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/troubleshooting-required-status-checks)
on commits. A title edit can take time to trigger a new result on the same commit.
For read-only validation, set `pull-requests: read` and pass `comment: 'false'`
under `with` on the action step.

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
| `comment` | `true` | Set to `false` to leave all comments untouched, regardless of `comment-on-success`. |
| `comment-on-success` | `always` | Choose `always`, `on-recovery`, or `never` for successful checks. |
| `github-token` | `github.token` | Use the built-in token for comment ownership and cleanup. |

Descriptions cannot start with emoji or task markers such as `WIP`, `[Draft]`,
`TODO`, or `FIXME`, regardless of case. Keep references such as `#123` in the PR
body. A PR number appended during squash merge falls outside the title limit.

## Success comments

Set `comment-on-success` on the action step to control when the action posts
a success comment.

| Value | When the title passes |
| --- | --- |
| `always` (default) | Post a success comment even if the first title passes. |
| `on-recovery` | Post a success comment only when replacing an existing warning from this action. |
| `never` | Remove any managed comment and stay silent. Use this to keep the previous behavior. |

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
