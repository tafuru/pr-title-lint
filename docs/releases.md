# Release policy

Publish each stable version as an [immutable GitHub release](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases).
Maintain a separate [major version tag](https://docs.github.com/en/actions/how-tos/create-and-publish-actions/using-immutable-releases-and-tags-to-manage-your-actions-releases)
for users who want compatible updates automatically.

| Reference | Example | Rule |
| --- | --- | --- |
| Full version | `v1.0.0` | Publish a GitHub release for this tag. Never move, delete, or reuse it. |
| Major version | `v1` | Point this Git tag at the latest stable release in the same major line. Never publish a GitHub release for it. |

For example, publishing `v1.0.1` advances `v1` and leaves `v1.0.0` intact.
Publishing `v2.0.0` creates `v2` and leaves `v1` on the latest stable 1.x release.

## Publish a stable version

Allow only one publisher at a time per major line, including retries.
Keep exclusive access from before publication through the major tag update
and final verification. This prevents an older release from overwriting a
newer one.

1. Choose a new `vMAJOR.MINOR.PATCH` version. Bump the patch for compatible
   fixes, the minor for compatible features, and the major for breaking changes.
   Treat changes that make previously valid titles fail under the default
   rules as breaking.
2. Select a reviewed commit with passing CI from `main` or, for a backport,
   the maintenance branch for the target release line. Record its full SHA.
   Confirm that CI tested the packaged action and reproduced the committed
   `dist/` files. Check that immutable releases are enabled.
3. Draft a GitHub release using the full version tag and the selected commit.
   Describe user-visible changes and any migration steps. Verify the target
   SHA and attach any assets before publishing. Publication locks the tag and
   assets. Ship corrections to the action in a new version.
4. Publish and verify that the release is immutable and its tag resolves to
   the selected SHA. Compare the new version with the other stable releases
   in the same major line. Stop here if a higher version already exists in
   that line. For example, if `v1.2.0` exists, publishing `v1.1.5` leaves
   `v1` unchanged. Publishing `v1.2.1` advances `v1` even if `v2` exists.
   Check the current major tag before updating it. If its target changed
   unexpectedly, stop and reconcile the releases. Otherwise, create or
   advance only the matching major tag to the verified commit.
5. Verify that both remote tags resolve to the selected commit. For a new
   major version, confirm that this publication did not move the previous
   major tag.

If a major tag update fails, leave the published release intact. Before
each retry, regain exclusive access to that major line if needed. Check
the remote tag and the highest stable version in that line again. Stop if
a newer stable version exists. If the tag already points to the intended
commit, skip the update. Otherwise, repeat the tag checks and update in
step 4, then verify the result as in step 5.

## Use a release in this repository

Recommend full version tags in the [README](../README.md). After the first
release, replace the SHA placeholder in the example and the direct SHA pin
in `.github/workflows/pr-title.yml` with the published full version tag.
Update the README development instructions in the same PR.

Run `gh actions-lock .github/workflows/pr-title.yml` and commit the updated
`.github/workflows/actions.lock` with the workflow. Verify that the locked
commit matches the release and that the existing CI pins are unchanged.
Review subsequent Dependabot updates to the version and lockfile together.
