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

**Suggested Next Steps:**

- [`gh-maven-build`](gh-maven-build.md), [`gh-nodejs-build`](gh-nodejs-build.md) — Run in each component directory to create individual build workflows

## Generator source

[bcgov/nr-repository-composer/tree/main/src/gh-common-mono-build](https://github.com/bcgov/nr-repository-composer/tree/main/src/gh-common-mono-build)
