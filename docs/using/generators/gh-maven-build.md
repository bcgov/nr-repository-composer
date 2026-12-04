# gh-maven-build

This generates the CI workflow and NR Broker intention files for building a Java
application using Maven in GitHub. The WAR artifact is packaged into an
[OCI artifact](../oci-artifacts.md) which can then be used in a Tomcat
deployment.

The build can optionally pull additional
[OCI artifacts as static assets](../oci-artifacts.md#static-assets) from other
builds (e.g., frontend artifacts for a backend service).

The generated files will appear in your `.github/workflows` and `.jenkins`
directories.

This generator should be run at the root directory of your component (service)
which should contain the `catalog-info.yaml` for it.

## Usage

```bash
./nr-repository-composer.sh . gh-maven-build
```

## Key prompts

| Prompt | Affects |
| --- | --- |
| **Project / Service** | Identifiers for the build; `Service` names the generated workflow. |
| **Type** | `service`, `website`, or `library`. A `library` skips packaging/publishing (only `deploy` runs). |
| **License** | SPDX license (default `Apache-2.0`) embedded in the build. |
| **Client ID** | Selects the Broker JWT secret. A blank Client ID supplies an empty token, just like an unset secret. |
| **GitHub Slug** | `<organization>/<repository>`; pre-filled from the git remote. |
| **Java version** | `8`, `11`, `17`, or `21` (default `8`) — selects the JDK image. |
| **Java pattern** | `SpringBoot`, `Tomcat`, or `unknown` (default `SpringBoot`) — shapes the packaged artifact. |
| **POM root** | Path to `pom.xml` relative to the component root (default `./`). |
| **Application Maven module** | `mavenArtifactModule`: child module path under the POM root for OCI metadata and WAR/JAR selection. Blank retains root-POM selection. The build command still builds the reactor. |
| **Maven library modules** | `mavenLibraryModules`: comma-separated paths under the component root; blank (default) disables additional publishing. Publishes selected modules and the component parent POM on `v*` tag pushes only. |
| **Published files/folders** | Artifact contents to publish (default `.`); skipped for `library` type. |
| **Base publish directory** | Directory under the component root where the package is staged (default `dist`); skipped for `library` type. |
| **OCI Artifacts** | JSON array of `[{"artifact":...,"output":...}]` static assets pulled from other builds (see [OCI Artifacts](../oci-artifacts.md#static-assets)). |
| **Unit tests path** | Path to a unit-test workflow to invoke from the build. |
| **Artifact repository type / path** | `GitHubPackages` (default) or `JFrogArtifactory`; the path defaults from the slug/type. |
| **Tools / local build secrets** | Comma-separated secret names the build needs; local secrets default to the tools list. |
| **Maven build arguments** | Maven CLI args; defaults to `--batch-mode -Dmaven.test.skip=true -Pgithub clean package` (`deploy` for libraries). |

At runtime, the workflow validates the Broker token. A missing, invalid, expired, or revoked token, a connection error/timeout, or an unsuccessful HTTP response emits a warning and allows an untracked build on `ubuntu-latest`. Only the token-validation step tolerates failure for builds; failed tests and cancellations still block the build. Successful validation retains Broker release checks, intention recording, and the configured custom runner. Deployment runner settings are unchanged, and deployment requires successful Broker token validation.

Without successful Broker token validation, tagged builds skip the check for an already-recorded release, so a version may be rebuilt and republished. No new build intention ID is produced.

## Publishing libraries alongside an application

Keep the component's type as `service`. For example, set these answers in
`catalog-composer.yaml`:

```yaml
spec:
  answers:
    mavenArtifactModule: api-rest-endpoints
    mavenLibraryModules: api-rest-client,api-rest-common,model
```

Regenerate with `gh-maven-build --headless --force`. The existing application
build, OCI publication, and workflow triggers remain in place. The additional
Maven step runs **only on push events for `v*` tags**, not pull requests, main
pushes, or manual dispatch (including dispatch on a tag). It selects the component
root (`.`) and exactly the listed modules, not `--also-make`, so application-only
modules are not deployed. Include all reactor dependencies and any intermediate
parent POM modules explicitly. The root parent POM is always included.

The selected reactor runs `clean package` and the pinned Maven Deploy Plugin
3.1.4 with `deployAtEnd=true`, targeting
`github::https://maven.pkg.github.com/${GITHUB_REPOSITORY}`. It uses the detected
`VERSION` for `${revision}`, matching the OCI artifact version, and
`GITHUB_USERNAME=github.actor` / `GITHUB_TOKEN` with the generated Maven server
ID `github`. Existing build-tool secrets are also supplied. POMs must use
CI-friendly `${revision}` versions and inherit the Flatten Maven Plugin
(`resolveCiFriendliesOnly`, bound to `process-resources` with `updatePomFile=true`)
so deployed parent references are usable outside the reactor. Extra Maven build
arguments/profiles from `mavenBuildCommand` are not inherited by this step;
required library configuration must be in the POMs.

Private Maven dependencies in other repositories need separate, approved
download credentials if the workflow token cannot access them. Maven packages
inherit the producing repository's permissions; the granular per-package
"Manage Actions access" mechanism used by other registries does not apply.
Before enabling release publication, configure Maven settings and distinct
server IDs for dependency reads and publication as needed, retaining the built-in
token for uploads. This generator does not provision cross-repository credentials.
Libraries using private Artifactory dependencies also require the configured
Artifactory build secrets.

Existing `type: library` projects retain their original build/deploy command;
`mavenLibraryModules` is for the additional application publishing path, not a
replacement for that command.

Maven release versions cannot be overwritten. Use a new version/tag for a new
release; a tag rebuild may fail when its Maven version already exists. Deployment
at the end avoids uploading before packaging completes, but is not an atomic
transaction across packages. OCI publication occurs first, so a Maven failure
can leave a successful OCI artifact and a failed workflow. Do not retry publication
blindly or delete existing releases automatically.

### Consumers and access

Consumers must configure the producing repository's Maven URL explicitly:

```xml
<repository>
  <id>github</id>
  <url>https://maven.pkg.github.com/OWNER/REPOSITORY</url>
</repository>
```

Use the lowercase GitHub owner/repository. Add repositories for transitive
dependencies hosted in other GitHub repositories or private registries; one
GitHub Packages URL is not an organization-wide Maven index. Enable snapshots
where a dependency uses a `-SNAPSHOT` version.

GitHub Packages Maven downloads require authentication, even for public
packages. In the consumer's Maven settings, match the repository ID:

```xml
<server>
  <id>github</id>
  <username>${env.GITHUB_USERNAME}</username>
  <password>${env.GITHUB_TOKEN}</password>
</server>
```

For Actions consuming private packages from another repository, use an approved
classic PAT with `read:packages` whose account has read access to every producing
repository, including transitive dependencies. Store it as an Actions secret and
supply it as the `GITHUB_TOKEN` environment variable referenced by these Maven
settings, with its account name as `GITHUB_USERNAME`; it is not the consumer
repository's automatically generated token. Adding `packages: read` to that
built-in token does not grant access to another private repository.

Local Maven downloads use the same classic PAT requirements. Authorize the token
for organization SAML SSO if required. Never commit tokens to POMs or settings.
If separate server IDs are used for separate repository URLs, configure matching
credentials for each ID. Package visibility and access policy are unchanged.
See [GitHub's Maven repository-scoped permissions](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages#permissions-for-repository-scoped-packages).

**Suggested Next Steps:**

- [`gh-oci-deploy-onprem`](gh-oci-deploy-onprem.md) — Set up on-premises OCI deployment workflow

## Generator source

[bcgov/nr-repository-composer/tree/main/src/gh-maven-build](https://github.com/bcgov/nr-repository-composer/tree/main/src/gh-maven-build)
