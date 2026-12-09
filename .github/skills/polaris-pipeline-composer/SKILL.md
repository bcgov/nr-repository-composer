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

## Maven Project Planning and Approval

For Maven repositories, run preflight and sync first, then complete this planning and validation before onboarding, changing repository configuration, or running generators. Use non-publishing inspection; if a safe build is necessary, obtain permission for its local effects first.

1. Discover Maven POMs and determine whether the repository contains a single project, a multi-module reactor (including nested aggregators), multiple independent projects, or a combination. Inspect module declarations, parent relationships, dependencies, packaging, profiles, and publication configuration, as well as existing catalogs, Location targets, Composer answers, workflows, and wrapper settings. Identify each project or reactor entrypoint; do not assume all POMs belong to one reactor or every project needs a job.
2. Propose catalogs only for selected projects or modules intended for publication, such as public libraries and services published as deployable artifacts. Do not propose a catalog for a parent, aggregator, or internal dependency solely because another project needs it; propose one only if it is itself a confirmed publication target. Identify unpublished projects or modules as build-only. Preserve existing catalogs and relationships unless the user confirms a change.
3. Group the selected projects or modules into independently published library and service builds. For each group, show the user the project or modules, catalog path and identity, publication target and all artifacts the proposed command would publish (including parent POMs and upstream modules), build entrypoint, and proposed job. Confirm which projects or modules should be published and cataloged, the publication targets, and exactly one build entrypoint per group with the user; ask about uncertain selections or boundaries rather than guessing. Being built, installed locally, or published incidentally by a Maven command does not by itself establish publication intent.
4. Use the existing `pomRoot` (relative to the component catalog) and `mavenBuildCommand` answers. Propose changes only when necessary and confirmed. For a single project or independent project, select its actual POM and do not add reactor selectors unnecessarily. For a multi-module reactor, add `-pl` and, when upstream reactor modules must be built, `-am` only when needed; check selectors against the chosen reactor entrypoint. A dependent service job must rebuild required upstream reactor modules in its own Maven invocation, not rely on artifacts handed between jobs. Job dependencies order jobs; they do not share their Maven workspace or local repository. Validate independent projects' dependency resolution separately; do not assume `-am` can build across reactors. If required local upstream sources cannot be rebuilt safely within the service job using the existing generator, stop.
5. Validate the proposed project selection and dependency resolution, including reactor dependency closure when applicable, with non-publishing Maven inspection or a safe build, including active profiles and the actual wrapper, working directory, and arguments. The generated build invokes `./mvnw` from the repository root; `pomRoot` sets the expected output location, not necessarily the build entrypoint for that command. Check how the wrapper and arguments select the POM rather than assuming `pomRoot` or `MAVEN_ARGS` is passed to Maven. Validate each proposed catalog and Location target, unique job/workflow names, dependency references and cycles, and the expected generated jobs. Check that the library `deploy` invocation publishes only the confirmed artifacts, including any parents or upstream modules selected by `-am`; never use a real deploy as a validation probe. Check the service workflow's actual artifact ID and packaging evaluation and expected `pomRoot` output path against the selected service. If the existing generator cannot represent the confirmed selection or publication scope safely, stop rather than inventing a setting or editing generated workflows.
6. Present the validated plan and any proposed POM, catalog, answer, or generated configuration changes for explicit approval before applying them. Preserve existing configuration without approval. If the plan changes, revalidate and obtain approval for the revised plan. Stop if anything remains ambiguous, validation fails, or the user does not confirm the plan.

`gh-common-mono-build` currently creates a job for every component in the root Location targets. A catalog-only component therefore requires a separate Composer job-selection change, which is not part of this task. Do not claim that a catalog-only target can safely be included without a job; stop if the approved plan requires that capability.

## Onboarding Check

Before running generators, check whether the target repository is already onboarded for the Polaris composer agent.

A repository is onboarded if all of the following are true:
- `catalog-info.yaml` exists and the catalog's `NRComposer` document records `gh-polaris-composer-agent` in its `spec.generators` sequence (in the sibling `catalog-composer.yaml`); the legacy `composer.io.nrs.gov.bc.ca/generators` annotation on `catalog-info.yaml` is still honoured as a fallback.
- `nr-repository-composer.sh` exists and is executable.
- `.github/skills/polaris-pipeline-composer/SKILL.md` exists.
- `.github/skills/refresh-polaris-pipeline/SKILL.md` exists.

If any check fails, propose the onboarding changes and obtain approval before modifying the repository. For Maven, complete the project plan first. Once approved, onboard the repository:
1. Run: `./nr-repository-composer.sh <target-repo> gh-polaris-composer-agent --headless --force`
2. Run: `./nr-repository-composer.sh <target-repo> nr-repository-composer --headless --force`
3. Verify execute permission: `test -x <target-repo>/nr-repository-composer.sh || chmod +x <target-repo>/nr-repository-composer.sh`
4. Commit the onboarding changes as a separate commit with message `chore: onboard repo for polaris composer agent`.
5. Push and open a PR for onboarding changes before proceeding to the refresh generators.
6. Once onboarding is merged (or confirmed acceptable to proceed on the same branch), continue with Path A.

If the repository is already onboarded, continue with Path A. After onboarding or any sync changes the inspected repository, rerun preflight and revalidate the plan before applying it.

## Path A: Single Repository Run

1. Open the target repository and identify the component roots.
2. Before planning or changing files, run preflight checks:
   - `command -v gh`
   - `gh auth status || gh api user --jq .login`
   - `command -v podman || command -v docker`
   - Verify `catalog-info.yaml` for existing components; a new catalog must be included in the approved Maven plan and created before running its generator
   - `git status --porcelain` must be empty
   - `git pull --ff-only`
   - `git diff --name-only --diff-filter=U` must be empty
   - Report a chat checklist with pass/fail status for each preflight check
   - Use `✅` for pass items and `❌` for failed items
   - If `git pull --ff-only` fails or merge conflicts are present, stop and hand off to a developer before running generators
3. Preserve existing prompt values and configuration. Apply only changes confirmed by the user; if required values or generated changes remain uncertain, stop and ask.
4. For Java/Maven apps, assess the POM settings needed by the confirmed pipeline before running generators:
   - `<version>${revision}</version>` — dynamic versioning used by the pipeline
   - `version-from-env` profile — activates `${revision}` from `VERSION` env var
   - `flatten-maven-plugin` — resolves `${revision}` in the published POM
   - `nr-artifactory` repository entry — access to NR Artifactory dependencies
   - Inspect the relevant effective POMs and inherited settings, not just text in a single `pom.xml`. Determine which settings are actually needed for the selected builds and publication targets; do not assume every example setting applies. For any missing prerequisite, propose the specific change using `bcgov/java-maven-pipeline-example` as a reference: `gh api repos/bcgov/java-maven-pipeline-example/contents/pom.xml --jq '.content' | base64 -d`
   - Apply a prerequisite change only after user approval. If it cannot be applied safely, stop and ask the developer to make the change manually.
5. After approval, create any planned catalogs and run the matching build generator in headless mode for each approved build group from its component root (using the repository's wrapper):
   - Node.js: `"<repo-root>/nr-repository-composer.sh" . gh-nodejs-build --headless --force`
   - Java/Maven: `"<repo-root>/nr-repository-composer.sh" . gh-maven-build --headless --force`
6. If a headless run fails on missing prompt values:
   - Inspect `catalog-info.yaml` and nearby generated config to infer any missing values you can justify confidently.
   - For values you cannot infer from the repo itself, consult the matching reference repo's `catalog-info.yaml` as a fallback:
     - Java/Maven: `gh api repos/bcgov/java-maven-pipeline-example/contents/catalog-info.yaml --jq '.content' | base64 -d`
     - Node.js: `gh api repos/bcgov/nodejs-sample/contents/catalog-info.yaml --jq '.content' | base64 -d`
   - Propose any values and obtain approval before adding them and rerunning.
   - Ask the user for any remaining value you cannot deduce confidently from the repo or the reference.
7. For confirmed deployable services, run deploy generator:
   - `"<repo-root>/nr-repository-composer.sh" . gh-oci-deploy-onprem --headless --force`
8. If a headless run fails on missing prompt values:
   - Inspect `catalog-info.yaml` and nearby generated config to infer any missing values you can justify confidently.
   - For values you cannot infer from the repo itself, consult the matching reference repo's `catalog-info.yaml` as a fallback:
     - Java/Maven: `gh api repos/bcgov/java-maven-pipeline-example/contents/catalog-info.yaml --jq '.content' | base64 -d`
     - Node.js: `gh api repos/bcgov/nodejs-sample/contents/catalog-info.yaml --jq '.content' | base64 -d`
   - Propose any values and obtain approval before adding them and rerunning.
   - Ask the user for any remaining value you cannot deduce confidently from the repo or the reference.
9. For approved monorepo jobs, run `./nr-repository-composer.sh . gh-common-mono-build --headless --force` at the repository root after the selected catalogs and build workflows exist, and verify its generated jobs match the approved plan. After generator runs, verify execute permissions on generated scripts at the repository root:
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
- Maven selection, publication scope, catalog-only handling, job configuration, or proposed changes are unvalidated or unconfirmed.
- `catalog-info.yaml` is missing or invalid for generator requirements.
- Diff includes unrelated churn outside expected generated artifacts.
- `git pull --ff-only` fails or unresolved merge conflicts are detected.

Do not force completion. Stop and provide a human-readable summary in chat.
Include the preflight pass/fail checklist and short failure reasons in the stop summary.
If missing prompt values remain after inspecting the catalog file and nearby repo context, ask the user only for those unresolved values.

## Validation Checklist

For each repository, confirm:

1. Build generator matches runtime.
2. Deploy generator for deployable services is `gh-oci-deploy-onprem`.
3. No deprecated deploy generator was used.
4. Commit scope is limited to intended generated files.
5. Final state is PR, no-op, or a stop with a human-readable summary in chat.
6. For Maven, the approved project or reactor selection, catalogs, entrypoints, jobs, dependency resolution, and actual publication scope match the validated plan; dependent service builds rebuild required upstream reactor modules.
