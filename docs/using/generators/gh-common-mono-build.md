# gh-common-mono-build

This generates a unified build orchestration workflow for monorepos in GitHub. It
reads all component `catalog-info.yaml` files defined in the root location entity
and creates a single build workflow that coordinates the building of all
components.

The generator determines build order from `spec.dependsOn` and
`spec.dependencyOf` relationships between components. A dependency is built
before the component that depends on it. `spec.subcomponentOf` describes
composition and does not affect build order.

The generated workflow file appears in `.github/workflows/build-release.yaml` and
delegates to each component's individual build workflow while managing job
dependencies.

## Usage

```bash
# Run at the monorepo root, after each component's catalog and build workflow exist
./nr-repository-composer.sh . gh-common-mono-build
```

## Inputs

This generator takes no prompts. It reads the root location entity created by
`backstage-location` and derives its workflow from:

- `spec.targets` — the list of component `catalog-info.yaml` files to build.
- `spec.dependsOn` — component dependencies to build first.
- `spec.dependencyOf` — components that must be built after this component.

References must include the entity kind, such as `component:library` or
`component:team/library`. The namespace defaults to the referring component's
namespace (or `default`). References to resources and components outside
`spec.targets` do not create build jobs. Duplicate relationships are included
only once; circular dependencies cause an error.

## Maven dependencies within a monorepo

Maven jobs in the orchestrated workflow always receive artifact-handoff inputs,
so Maven components that consume libraries built in the same workflow run need
no extra opt-in. Optionally, restrict jobs to configured components using the
root `catalog-composer.yaml`:

```yaml
spec:
  answers:
    configuredBuildsOnly: true
```

List components in the root Location and declare component `dependsOn`
relationships. With `configuredBuildsOnly: true`, only components with a
configured Maven, Node.js, or Docker build generator get jobs; other catalogs
remain discoverable. This setting defaults to false for compatibility.

Existing Maven monorepos must regenerate their component workflows with
`gh-maven-build` after upgrading the composer; orchestrated runs pass handoff
inputs that older generated workflows do not declare.

An entrypoint library with `reactorPattern: true` and
`reactorDependencies: also-make` builds and publishes the selected project and
all upstream Maven reactor projects in one job. Catalog-only upstream libraries
are mapped to that job through their dependency relationships, without a
separate member list. Maven validates those cataloged POMs are actually in the
selected reactor before publication. An upstream cataloged Maven library with
its own build job is rejected to avoid publishing it twice. Other libraries can
keep their own jobs. `spec.subcomponentOf` does not configure reactor membership.

The caller passes transitive Maven library jobs to each Maven job. Each library
job stages its installed Maven coordinates into run-scoped GitHub Actions
artifacts. A reactor job stages every selected project.
Later jobs download those artifacts into an isolated local Maven repository;
they do not depend on a shared snapshot tag. Non-Maven workflows are unchanged.

Library commands must contain exactly one `deploy` lifecycle goal and must not
invoke deploy plugin goals or select a POM or reactor projects. Each library
job deploys its selected projects to the configured Maven repository whenever
the build produces an artifact for external consumption: `v*` tag pushes,
manual branch runs, and pushes that update an existing PR from the same
repository targeting `main`. PR creation, reopening, and fork PRs do not
publish. With `also-make`, every upstream project selected by Maven is
published too; changes to the Maven dependency graph can change publication
scope. On builds that do not publish, the job uses `install` instead.

Non-release versions use `<DEFAULT_VERSION>-SNAPSHOT`; separate runs can
overwrite the same published snapshot. The in-run artifact handoff remains
isolated even when a build does not publish. Maven release versions may be
immutable, so a partially published release must be investigated before
retrying.

Each component's POM must be valid as an independent Maven project, use the same
CI-friendly `${revision}`, activate that revision from the `VERSION` environment
variable, and produce a flattened POM suitable for consumers. The parent
component needs its own catalog directory. A catalog in `maven-parent/` can
point to a repository-root parent POM by setting `pomRoot: ../`. Declare
`dependsOn` relationships for every cataloged upstream library needed by a
consumer so the caller transfers its artifacts, including transitively.
Upstream modules without their own catalog are also staged and published if
selected by `also-make`. The job needs Python 3 and the Maven Help Plugin to
discover the reactor's effective POMs.
Maven settings, credentials for external dependencies, and
`DEFAULT_VERSION` must be configured for all jobs. The handoff does not grant
access to private packages in other repositories.

**Suggested Next Steps:**

- [`gh-maven-build`](gh-maven-build.md), [`gh-nodejs-build`](gh-nodejs-build.md) — Run in each component directory to create individual build workflows

## Generator source

[bcgov/nr-repository-composer/tree/main/src/gh-common-mono-build](https://github.com/bcgov/nr-repository-composer/tree/main/src/gh-common-mono-build)
