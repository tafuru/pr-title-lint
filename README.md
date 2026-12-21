# PR Title Lint

Check pull request titles against Conventional Commits. By default, the action
posts a success comment when the title passes. An invalid title fails the check
and gets a comment explaining how to fix it. The action never changes the title.

- `fix(api): retry timed-out requests`
- `feat!: remove legacy flags`

## Set up

The first release is pending. Replace `FULL_COMMIT_SHA` in both steps with the
same reviewed 40-character commit SHA containing the built action.

Save this workflow as `.github/workflows/pr-title.yml`. It needs no checkout,
dependency installation, or build.

```yaml
name: PR title
on:
  pull_request:
    types: [opened, edited, reopened, synchronize]
  pull_request_target:
    types: [opened, edited, reopened, synchronize]

permissions: {}

jobs:
  validate:
    # Only the read-only run should publish the required check name.
    name: ${{ github.event_name == 'pull_request' && 'Validate PR title' || 'Skip title validation' }}
    if: github.event_name == 'pull_request'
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

  feedback:
    name: Explain PR title violations
    if: github.event_name == 'pull_request_target'
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write
    concurrency:
      group: pr-title-feedback-${{ github.event.pull_request.number }}
      cancel-in-progress: false
    steps:
      - uses: tafuru/pr-title-lint@FULL_COMMIT_SHA
```

Each event starts a separate run. Only the read-only `pull_request` job publishes
**Validate PR title**. The `pull_request_target` job manages comments using the
trusted workflow on the default branch, including for fork PRs. Never run PR
code in [that privileged context](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target).

After the first run, require **Validate PR title** in the target branch ruleset.
GitHub evaluates [required checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/troubleshooting-required-status-checks)
on commits. A title edit can take time to trigger a new result on the same commit.
For read-only operation, remove the `pull_request_target` trigger and the
`feedback` job.

## Rules and inputs

Use `type(scope)!: description`. The scope and breaking change marker are optional.
Use one ASCII space after the colon, single spaces between words, and no outer
whitespace. Prefer a short imperative phrase in English. The action checks the
initial character, leaving grammar and meaning to reviewers.

Set the same validation inputs on both steps. Lists use one entry per line.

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
| `comment-on-success` | `always` | Choose `always`, `on-recovery`, or `never` for the feedback job. |
| `github-token` | `github.token` | Use the built-in token for comment ownership and cleanup. |

Descriptions cannot start with emoji or task markers such as `WIP`, `[Draft]`,
`TODO`, or `FIXME`, regardless of case. Keep references such as `#123` in the PR
body. A PR number appended during squash merge falls outside the title limit.

## Success comments

Set `comment-on-success` in the feedback step to control when the action posts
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
only with `comment: false`. Invalid settings and API errors fail the step.
Repository policies can restrict writes for forks or Dependabot.

## Development

Use Node.js 24. Run `npm ci --ignore-scripts` and `npm run check` to type-check,
lint, rebuild, and test. Commit the generated `dist/` files with source changes.
The packaged action tests use a local HTTP server.
