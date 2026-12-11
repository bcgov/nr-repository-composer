<!-- README-buildenv.md.tpl:START -->

### Setting Up Your Build Environment

Use the `env.sh` script to initialize your build or development runtime environment.

Refer to [nr-polaris-docs](https://bcgov.github.io/nr-polaris-docs/#/BUILD) for more information on how `env.sh` sets up the build environment.

#### Usage

```bash
source env.sh [mode] [path] [--skip-vault]
```

**Parameters:**
- `mode`: `build` (default) or `local`
  - `build` mode: Setup for builds
  - `local` mode: Setup for local development runtime
- `path`: Directory containing catalog-info.yaml (default: current directory)
- `--skip-vault`: Skip Vault authentication (for offline/CI scenarios)

#### Examples

<% if (!isMonorepo) { -%>
<!-- Single Service Repository -->
```bash
# Load build environment
source env.sh

# Load local development runtime environment
source env.sh local

# Skip Vault authentication
source env.sh build --skip-vault
```
<% } else if (isMonorepo) { -%>
<!-- Monorepo Repository (Location with Components) -->

```bash
<% services.filter(service => service.hasBuild).forEach(service => { -%>
# Load build environment for <%= service.name %>
source env.sh build <%= service.directory === '.' ? '.' : `./${service.directory}` %>
<% }); -%>
```
<% } -%>
<% if (hasMavenBuild) { -%>

#### Setting the Artifact Version

The `pom.xml` uses a `VERSION` environment variable and the `${revision}` property for the project version (see https://maven.apache.org/guides/mini/guide-maven-ci-friendly.html).

A profile named `version-from-env` activates automatically when the `VERSION` environment variable is present and sets `${revision}` to its value.

When the environment variable is absent, the POM uses the hardcoded value in the properties section.

The Flatten Maven Plugin is used for install / deploy as described in the official Maven CI Friendly guide.

| Context | Version resolved |
|---|---|
| **Local build — no env var, no env.sh** | Maven uses the default version configured in the POM |
| **Local build — after `source env.sh`** | `.env-build.sh` resolves `VERSION` by precedence: `VERSION` env var → `pom.xml` (via `mvn help:evaluate`) → a `VERSION` file beside `catalog-info.yaml` → `0.0.0-SNAPSHOT` |
| **CI/CD — branch or PR** | Version detection generally uses `<base>-<pr-or-branch>-SNAPSHOT`; configured snapshot-publishing modes may use the default snapshot version |
| **CI/CD — tag `v1.2.3`** | Version detection strips the `v` prefix and passes `VERSION=1.2.3` to Maven |

The `VERSION` file is a fallback only: it is consulted when no `VERSION` environment
variable is set and `mvn help:evaluate` cannot resolve a version from `pom.xml`. It
must contain a single version string (for example `1.2.0-SNAPSHOT`); surrounding
whitespace is ignored.

To build with a specific version locally, set the `VERSION` environment variable —
it takes precedence over `pom.xml` and the `VERSION` file:

```bash
export VERSION=1.2.0-SNAPSHOT
source env.sh build --skip-vault
<% if (isMonorepo) { -%>
unset MAVEN_ARGS
<% } -%>
./mvnw clean package
```

Or as a one-liner (no shell modification):

```bash
VERSION=1.2.0-SNAPSHOT ./mvnw clean package
```
<% } -%>

<!-- Please add section showing how to build this application after the template marker -->

<!-- README-buildenv.md.tpl:END -->
