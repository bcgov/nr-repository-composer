# backstage

This builds a [Backstage component entity](https://backstage.io/docs/features/software-catalog/descriptor-format/#kind-component)
and outputs it to the file `./catalog-info.yaml`. A Backstage component entity is
equivalent to an NR Broker service. Automation and software catalogs will read
this file to understand your component.

Single-component (service) repositories should run this generator at the root of
the repository. If you have a monorepo (multiple components in a single
repository), you should run the `backstage-location` generator at the root
instead. This generator is then run in the individual directories for each
component.

The generator will prompt you for various information about your component
(service). Other generators will read from the catalog file and may store
additional information in this file.

For each component entity, developers should manually define the relationships
`subcomponentOf`, `consumesApis`, `dependsOn`, and `dependencyOf`. Component
`dependsOn` and `dependencyOf` relationships determine monorepo build order.

| Field | What it expresses / semantics | Use cases / when to use it | What it does *not* do |
| --- | --- | --- | --- |
| **`spec.subcomponentOf`** | States that a component is part of a larger component. | Use when your software architecture has components that are "parts" of other components. For example: a mobile app component might have subcomponents (UI framework, plugin modules, etc.), or a larger system composed of many smaller deployable pieces where you want to reflect that part-of hierarchy. It helps with visualization and understanding boundaries. | It does *not* imply a build, API, or runtime dependency. It's about composition or structure ("this is part of that") rather than "using", "invoking", or "depending on". |
| **`spec.consumesApis`** | States that a component uses (calls) one or more APIs. | When your component needs to call external APIs (internal or third-party) and you want to document that dependency: e.g. "this service consumes the User API", "this frontend calls the Payments API". Good for tracking API dependencies, understanding coupling, impact analysis. If an API changes, you can trace what components will be impacted. | It does *not* capture all dependencies (for instance low-level infrastructure or resources) and doesn't imply subcomponent relationship. Also doesn't capture "resource" dependencies like databases, storage, etc.—those are better done via `dependsOn`. Also, it's not about "part of" structure but about "uses / invokes". |
| **`spec.dependsOn`** | States that a component (or resource) depends on other components or resources. | Use when your component needs something else to operate, but that thing is *not* necessarily an API: e.g. a database, a message queue, another service, infrastructural resource, or even another component for build-time or runtime dependency. It covers both resource kind entities and component kind entities. | It's less specific: doesn't distinguish *how* the dependency is used ("via API", "via sharing library", etc.). And doesn't imply "is part of". Also, if an API dependency is relevant, using `consumesApis` gives semantics that are more specific / meaningful in API-centric views. |
| **`spec.dependencyOf`** | States that other components or resources depend on this component. | Use to declare the inverse of `dependsOn` from the dependency's catalog. | It does not imply a composition or API relationship. |

## Usage

```bash
# Single-component repository (run at the component root)
./nr-repository-composer.sh . backstage
```

## Key prompts

| Prompt | Affects |
| --- | --- |
| **Project** | Repository/project identifier; required (validated as alphanumeric/hyphen). Used by other generators to name workflows.  Becomes `spec.system` in `catalog-info.yaml` |
| **Service** | Component/service identifier; required. Becomes `metadata.name` in `catalog-info.yaml`. |
| **Type** | `service`, `website`, or `library` — written to `spec.type`. A `library` type cannot be deployed. |
| **Tags** | Comma-separated list of tags for categorizing and searching the component in the catalog UI (e.g. `java, api, backend`) — written to `metadata.tags`. Leave blank for none. |
| **Lifecycle** | `experimental`, `production`, or `deprecated` (default `production`) — written to `spec.lifecycle`. |
| **License** | SPDX license identifier (default `Apache-2.0`). |
| **Owner** | Team or owner recorded in `metadata.owner`. |
| **Description / Title** | Free-text catalog metadata. |
| **GitHub Slug** | `<organization>/<repository>`; pre-filled from the git remote and reused by build/deploy generators. |

The **Project** prompt defaults to the first named `kind: System` found by the
repository catalog scan, starting at the root catalog and following Location
targets. Create one with [`backstage-system`](backstage-system.md).
An existing `spec.system` is preserved; use `--ask-answered` to change it.

**Suggested Next Steps:**

- [`backstage-api`](backstage-api.md) — Describe APIs exposed by the component
- [`backstage-instances`](backstage-instances.md) — Record deployed environments and URLs in the component's `metadata.links`
- [`gh-common-mono-build`](gh-common-mono-build.md), [`gh-maven-build`](gh-maven-build.md), [`gh-nodejs-build`](gh-nodejs-build.md) — Set up build pipeline
- [`gh-docs-deploy`](gh-docs-deploy.md) — Set up GitHub Pages documentation deployment
- [`migrations`](migrations.md) — Set up database migration files

## Example website with a dependent library component

```yaml
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: artist-web
  description: The place to be, for great artists
spec:
  type: website
  lifecycle: production
  owner: artist-relations-team
  consumesApis:
    - component:artist-api
  dependsOn:
    - component:artist-common
    - resource:artists-db
```

```yaml
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: artist-common
  description: Common library for artist portal
spec:
  type: library
  lifecycle: production
  owner: artist-relations-team
  subcomponentOf: component:artist-web
```
## Generator source

[bcgov/nr-repository-composer/tree/main/src/backstage](https://github.com/bcgov/nr-repository-composer/tree/main/src/backstage)