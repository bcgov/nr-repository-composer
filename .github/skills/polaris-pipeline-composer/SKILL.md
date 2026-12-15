---
name: polaris-pipeline-composer
description: "Use when staff need to apply latest Polaris Pipeline generator updates to one or more application repositories using direct-in-target-repo execution with consistent preflight checks and outcome tracking."
---

# Polaris Pipeline Composer Skill

## When To Use

Use this skill for staff-supervised updates that apply the latest Polaris Pipeline generated build and deploy workflows in application repositories. For a chat-driven entry point, invoke the `/refresh-polaris-pipeline` skill installed in the target repository.

## Inputs

- Organization and repository name.
- Component path in repo (for monorepos).
- Service runtime (`nodejs` or `maven`).
- Whether run is single-repo or repeated across a list.

## Optional Maven Monorepo Discovery

When asked to design or create monorepo catalogs, first inspect the repository
without changing it. Identify independent POMs and aggregators; trace each
aggregator's `modules`, parent POM, module POM coordinates, direct dependencies,
profiles, and relevant build plugins. Match local dependencies by Maven
coordinates, not folder names alone; flag inherited, profile-dependent,
external, or otherwise unresolved relationships for review. Do not assume
that a library is public or that a WAR is the deployment target.

Present a proposed catalog and build graph, including reactor boundaries,
dependency ordering, publication candidates, deployable artifacts, and any
uncertainties. Ask the user to confirm the public libraries and deployable
artifacts before writing catalogs or changing POMs. Preserve existing catalogs,
ownership, and relationships; do not overwrite unrelated user changes.

Use `spec.dependsOn` and
`spec.dependencyOf` for ordering and Maven handoff; `spec.subcomponentOf` does
not configure reactor membership or ordering. Components can opt into a
reactor POM and must explicitly choose whether to also build upstream modules.
With `configuredBuildsOnly: true`, only components with configured build
generators get jobs. Catalog-only upstream libraries can be represented by an
`also-make` library entrypoint; no member list is required.
Check that published POMs have resolvable parents and dependencies, including
modules without their own publication job.

Orchestrated Maven jobs always receive artifact-handoff inputs, so library
jobs stage each selected project's artifact for dependent jobs
in the same workflow run. Consumers restore them into an isolated Maven
repository; this does not grant access to external private packages. Libraries
are deployed on `v*` tag pushes, which are not restricted to `main`, on manual
branch runs, and on pushes that update an existing same-repository PR
targeting `main`; PR creation, reopening, and fork PRs do not publish.
Published snapshots can be overwritten by later runs. With `also-make`, a
library job publishes all selected upstream projects. Review the Maven graph
for unintended publication whenever dependencies change.

After approval and preflight, create or update the root Location and component
catalogs using the reviewed graph, preserving known dependencies. If generating
workflows is in scope, configure each independent build or reactor entrypoint
with `gh-maven-build`.
Generate the individual build workflows first, then run from the
repository root:
`./nr-repository-composer.sh . gh-common-mono-build --headless --force`.
The legacy `maven-publish` grouping annotation is rejected; review publication
changes before removing it and regenerating all affected workflows. Review job
ordering, publication flags and Maven/OCI
side effects before committing or triggering a run. Summarize edits and
unresolved issues.

When only discovery is requested, do not run build or deployment generators,
publish, commit, or push. Before making a requested target-repository update,
follow the onboarding and preflight checks below. Treat Maven execution as
project code execution; only evaluate trusted POMs and report missing
credentials or dependencies instead of guessing.

## Onboarding Check

Before running generators, check whether the target repository is already onboarded for the Polaris composer agent.

A repository is onboarded if all of the following are true:
- `catalog-info.yaml` exists and the catalog's `NRComposer` document records `gh-polaris-composer-agent` in its `spec.generators` sequence (in the sibling `catalog-composer.yaml`); the legacy `composer.io.nrs.gov.bc.ca/generators` annotation on `catalog-info.yaml` is still honoured as a fallback.
- `nr-repository-composer.sh` exists and is executable.
- `.github/skills/polaris-pipeline-composer/SKILL.md` exists.
- `.github/skills/refresh-polaris-pipeline/SKILL.md` exists.

If any check fails, onboard the repository first:
1. Run: `./nr-repository-composer.sh <target-repo> gh-polaris-composer-agent --headless --force`
2. Run: `./nr-repository-composer.sh <target-repo> nr-repository-composer --headless --force`
3. Verify execute permission: `test -x <target-repo>/nr-repository-composer.sh || chmod +x <target-repo>/nr-repository-composer.sh`
4. Commit the onboarding changes as a separate commit with message `chore: onboard repo for polaris composer agent`.
5. Push and open a PR for onboarding changes before proceeding to the refresh generators.
6. Once onboarding is merged (or confirmed acceptable to proceed on the same branch), continue with Path A.

If the repository is already onboarded, skip directly to Path A.

## Path A: Single Repository Run

1. Open target repository and move to component root.
2. Run preflight checks:
   - `command -v gh`
   - `gh auth status || gh api user --jq .login`
   - `command -v podman || command -v docker`
   - `test -f catalog-info.yaml`
   - `git status --porcelain` must be empty
   - `git pull --ff-only`
   - `git diff --name-only --diff-filter=U` must be empty
   - Report a chat checklist with pass/fail status for each preflight check
   - Use `✅` for pass items and `❌` for failed items
   - If `git pull --ff-only` fails or merge conflicts are present, stop and hand off to a developer before running generators
3. Assume required prompt values are already configured.
4. For Java/Maven workflow generation, check POM prerequisites before running generators:
   - `<version>${revision}</version>` — dynamic versioning used by the pipeline
   - `version-from-env` profile — activates `${revision}` from `VERSION` env var
   - `flatten-maven-plugin` — resolves `${revision}` in the published POM
   - `nr-artifactory` repository entry — access to NR Artifactory dependencies
   - Check each pattern with `grep` against `pom.xml`. For each missing pattern:
     - Apply the change to `pom.xml` using `bcgov/java-maven-pipeline-example` as a reference: `gh api repos/bcgov/java-maven-pipeline-example/contents/pom.xml --jq '.content' | base64 -d`
     - Summarize changes in chat before continuing.
     - If the POM structure is unusual and the change cannot be applied safely, stop and ask the developer to make the change manually.
5. If build workflow generation is in scope, run the matching build generator in
   headless mode; skip this step for catalog-only requests:
   - Node.js: `./nr-repository-composer.sh . gh-nodejs-build --headless --force`
   - Java/Maven: `./nr-repository-composer.sh . gh-maven-build --headless --force`
6. If a headless run fails on missing prompt values:
   - Inspect `catalog-info.yaml` and nearby generated config to infer any missing values you can justify confidently.
   - For values you cannot infer from the repo itself, consult the matching reference repo's `catalog-info.yaml` as a fallback:
     - Java/Maven: `gh api repos/bcgov/java-maven-pipeline-example/contents/catalog-info.yaml --jq '.content' | base64 -d`
     - Node.js: `gh api repos/bcgov/nodejs-sample/contents/catalog-info.yaml --jq '.content' | base64 -d`
   - Summarize any values you add before rerunning.
   - Ask the user for any remaining value you cannot deduce confidently from the repo or the reference.
7. If deployment changes are in scope, run the deploy generator; skip it for
   build-only or catalog-only requests:
   - `./nr-repository-composer.sh . gh-oci-deploy-onprem --headless --force`
8. If a headless run fails on missing prompt values:
   - Inspect `catalog-info.yaml` and nearby generated config to infer any missing values you can justify confidently.
   - For values you cannot infer from the repo itself, consult the matching reference repo's `catalog-info.yaml` as a fallback:
     - Java/Maven: `gh api repos/bcgov/java-maven-pipeline-example/contents/catalog-info.yaml --jq '.content' | base64 -d`
     - Node.js: `gh api repos/bcgov/nodejs-sample/contents/catalog-info.yaml --jq '.content' | base64 -d`
   - Summarize any values you add before rerunning.
   - Ask the user for any remaining value you cannot deduce confidently from the repo or the reference.
9. After generator runs, verify execute permissions on generated scripts:
   - `test -x nr-repository-composer.sh || chmod +x nr-repository-composer.sh`
   - For Java/Maven apps: `test -x mvnw || chmod +x mvnw`
10. Review changed files and ensure only expected generated Polaris Pipeline artifacts changed.
11. If there are changes, create a composer branch, commit, push, and open a pull request:
   - `git checkout -b feat/polaris-composer-<service>`
   - `git add <expected-generated-files>`
   - `git commit -m "chore: refresh Polaris Pipeline files"`
   - `git push -u origin feat/polaris-composer-<service>`
   - For multiline PR content, write the PR body to a temporary Markdown file and use `--body-file`.
   - Example:
     - `cat > /tmp/pr-body.md <<'EOF'`
     - `## Summary`
     - `- Describe generated changes.`
     - ``
     - `## Validation`
     - `- List checks performed.`
     - `EOF`
     - `gh pr create --base main --head feat/polaris-composer-<service> --title "chore: refresh Polaris Pipeline files" --body-file /tmp/pr-body.md`
   - Do not pass escaped newline sequences like `\n` to `--body`; GitHub will render them as literal text.
12. If there are no changes, exit cleanly.

## Path B: Multi-Repo Staff Session

1. Prepare a repo list and process one repository at a time.
2. Apply Path A fully for each repository before moving to the next.
3. After each repository, record one outcome:
   - PR opened
   - No changes needed
   - Stopped with a human-readable summary in chat

## Stop Conditions

Stop the run for a repository if:

- Required prompts cannot be resolved safely.
- `catalog-info.yaml` is missing or invalid for generator requirements.
- Diff includes unrelated churn outside expected generated artifacts.
- `git pull --ff-only` fails or unresolved merge conflicts are detected.

Do not force completion. Stop and provide a human-readable summary in chat.
Include the preflight pass/fail checklist and short failure reasons in the stop summary.
If missing prompt values remain after inspecting the catalog file and nearby repo context, ask the user only for those unresolved values.

## Validation Checklist

For each repository, confirm:

1. If a build generator was run, it matches the runtime.
2. If a deploy generator was run, it is `gh-oci-deploy-onprem`.
3. No deprecated deploy generator was used.
4. Commit scope is limited to intended generated files.
5. Final state is PR, no-op, or a stop with a human-readable summary in chat.
