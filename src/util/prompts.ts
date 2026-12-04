import chalk from 'chalk';
import { extractGitHubSlug, getGitRepoOriginUrl } from '../util/git.js';
import { alphaDashValidate } from '../util/github.js';
import { TOOLS_DEFAULT_PROPERTIES } from './constants.js';
import { STANDARD_ENVIRONMENTS } from './instances.js';
import { PromptQuestion } from 'yeoman-generator';
import { isDocumentProp, propRecord } from './yaml.js';

export const PROMPT_LOCATION_TARGETS: PromptQuestion = {
  type: 'input',
  name: 'locationTargets',
  message: 'Targets (comma-separated list of paths):',
  default: '',
};

export const PROMPT_PROJECT: PromptQuestion = {
  type: 'input',
  name: 'projectName',
  message: 'Project:',
  validate: alphaDashValidate,
};

export const PROMPT_SERVICE: PromptQuestion = {
  type: 'input',
  name: 'serviceName',
  message: 'Service:',
  validate: alphaDashValidate,
};

export const PROMPT_DESCRIPTION: PromptQuestion = {
  type: 'input',
  name: 'description',
  message: 'Description:',
};

export const PROMPT_TITLE: PromptQuestion = {
  type: 'input',
  name: 'title',
  message: 'Title:',
};

export const PROMPT_TYPE: PromptQuestion = {
  type: 'select',
  name: 'type',
  message: 'Type:',
  choices: ['documentation', 'service', 'website', 'library', 'other'],
  description: 'spec.type',
};

export const PROMPT_LIFECYCLE: PromptQuestion = {
  type: 'input',
  name: 'lifecycle',
  message: 'Lifecycle (experimental, production, deprecated):',
  default: 'production',
};

export const PROMPT_LICENSE: PromptQuestion = {
  type: 'input',
  name: 'license',
  default: 'Apache-2.0',
  message: 'License (SPDX):',
};
export const PROMPT_OWNER: PromptQuestion = {
  type: 'input',
  name: 'owner',
  message: 'Owner:',
};

export const PROMPT_TAGS: PromptQuestion = {
  type: 'input',
  name: 'tags',
  message: 'Tags (comma-separated, e.g., java, api, frontend):',
  default: '',
};

export const PROMPT_GITHUB_PROJECT_SLUG: PromptQuestion = {
  type: 'input',
  name: 'gitHubProjectSlug',
  message: 'GitHub Slug (<organization or owner>/<repository>):',
  default: extractGitHubSlug(getGitRepoOriginUrl()) ?? '',
};

export const PROMPT_API_NAME: PromptQuestion = {
  type: 'input',
  name: 'apiName',
  message: 'API name:',
  validate: alphaDashValidate,
};

export const PROMPT_API_DESCRIPTION: PromptQuestion = {
  type: 'input',
  name: 'apiDescription',
  message: 'API description (optional):',
  default: '',
};

export const PROMPT_API_TYPE: PromptQuestion = {
  type: 'input',
  name: 'apiType',
  message: 'API definition type (openapi, asyncapi, graphql, grpc):',
  default: 'openapi',
  validate: (input: string) => Boolean(input.trim()) || 'API type is required',
};

export const PROMPT_API_LIFECYCLE: PromptQuestion = {
  type: 'select',
  name: 'apiLifecycle',
  message: 'API lifecycle:',
  choices: ['experimental', 'production', 'deprecated'],
  default: 'production',
};

export const PROMPT_API_OWNER: PromptQuestion = {
  type: 'input',
  name: 'apiOwner',
  message: 'API owner:',
  validate: (input: string) => Boolean(input.trim()) || 'API owner is required',
};

export const PROMPT_API_SYSTEM: PromptQuestion = {
  type: 'input',
  name: 'apiSystem',
  message: 'API system (optional):',
  default: '',
};

export const PROMPT_API_DEFINITION: PromptQuestion = {
  type: 'input',
  name: 'apiDefinition',
  message: 'API definition (YAML/JSON text or path to a definition file):',
  validate: (input: string) =>
    Boolean(input.trim()) || 'API definition is required',
};

export const PROMPT_SYSTEM_NAME: PromptQuestion = {
  type: 'input',
  name: 'systemName',
  message: 'System name:',
  validate: alphaDashValidate,
};

export const PROMPT_SYSTEM_DESCRIPTION: PromptQuestion = {
  type: 'input',
  name: 'systemDescription',
  message: 'System description (optional):',
  default: '',
};

export const PROMPT_SYSTEM_OWNER: PromptQuestion = {
  type: 'input',
  name: 'systemOwner',
  message: 'System owner:',
  validate: (input: string) =>
    Boolean(input.trim()) || 'System owner is required',
};

export const PROMPT_SYSTEM_DOMAIN: PromptQuestion = {
  type: 'input',
  name: 'systemDomain',
  message: 'System domain (optional):',
  default: '',
};

export const PROMPT_SYSTEM_TYPE: PromptQuestion = {
  type: 'input',
  name: 'systemType',
  message: 'System type (e.g., product, service, feature-set):',
  default: 'product',
};

/**
 * Deployed-instance prompts used by the `backstage-instances` generator.
 * Answers are stored on a Component metadata.links entry.
 */
export const PROMPT_INSTANCE_ENV: PromptQuestion = {
  type: 'select',
  name: 'instanceEnv',
  message: 'Instance environment (custom link env field):',
  choices: [...STANDARD_ENVIRONMENTS],
  default: 'production',
};

export const PROMPT_INSTANCE_NAME: PromptQuestion = {
  type: 'input',
  name: 'instanceName',
  message:
    'Instance title (optional, defaults to the environment; set to distinguish multiple instances in one environment):',
  default: '',
};

export const PROMPT_INSTANCE_URL: PromptQuestion = {
  type: 'input',
  name: 'instanceUrl',
  message: 'Instance URL (required):',
  default: '',
  validate: (input: string) => {
    try {
      new URL(input.trim());
      return true;
    } catch {
      return 'Enter a valid absolute URL';
    }
  },
};

export const PROMPT_CLIENT_ID: PromptQuestion = {
  type: 'input',
  name: 'clientId',
  message: 'Client ID:',
  default: '',
};

export const PROMPT_UNIT_TESTS_PATH: PromptQuestion = {
  type: 'input',
  name: 'unitTestsPath',
  message: 'Path to unit tests (./.github/workflows/test.yaml):',
  default: '',
};

export const PROMPT_POST_DEPLOY_TESTS_PATH: PromptQuestion = {
  type: 'input',
  name: 'postDeployTestsPath',
  message: 'Path to post deploy tests (./.github/workflows/postDeploy.yaml):',
  default: '',
};

export const PROMPT_PUBLISH_ARTIFACT_SUFFIX: PromptQuestion = {
  type: 'input',
  name: 'publishArtifactSuffix',
  message: 'Published files/folders:',
  default: 'dist',
};

export const PROMPT_PUBLISH_BASE_DIRECTORY: PromptQuestion = {
  type: 'input',
  name: 'publishBaseDirectory',
  message: 'Base publish directory:',
  default: 'dist',
};

export const PROMPT_DEPLOY_ON_PREM: PromptQuestion = {
  type: 'confirm',
  name: 'deployOnPrem',
  message: 'Deploy on-prem (deprecated):',
  default: false,
};

export const PROMPT_SCHEMA_NAME: PromptQuestion = {
  type: 'input',
  name: 'schemaName',
  message: 'Schema(s):',
};

export const PROMPT_SCHEMA_MIGRATION_TOOL: PromptQuestion = {
  type: 'input',
  name: 'schemaMigrationTool',
  default: 'flyway',
  message: 'Tool (manual, flyway, liquibase):',
};

export const PROMPT_SCHEMA_MIGRATION_TYPE: PromptQuestion = {
  type: 'input',
  name: 'schemaMigrationType',
  default: '',
  message: 'Type (oracle, mongodb, postgressql, etc.):',
};

export const PROMPT_SCHEMA_MIGRATION_BASE_PATH: PromptQuestion = {
  type: 'input',
  name: 'schemaMigrationBasePath',
  default: '',
  message: 'Base path:',
};

export const PROMPT_DEPLOYMENT_CONFIG_PATHS: PromptQuestion = {
  type: 'input',
  name: 'deploymentConfigPaths',
  message: 'Deployment config paths (comma-separated):',
  default: 'playbooks',
};

export const PROMPT_PLAYBOOK_PATH: PromptQuestion = {
  type: 'input',
  name: 'playbookPath',
  message: 'Playbook path:',
  default: 'playbooks',
};
export const PROMPT_ARTIFACT_SRC: PromptQuestion = {
  type: 'select',
  name: 'artifactSrc',
  message: 'Artifact source:',
  choices: [
    { name: 'This repository', value: 'repo' },
    { name: 'GitHub (public)', value: 'github' },
    { name: 'Artifactory (private)', value: 'artifactory' },
  ],
  default: 'repo',
};
export const PROMPT_OCI_ARTIFACTS: PromptQuestion = {
  type: 'input',
  name: 'ociArtifacts',
  message:
    'OCI static assets [{"artifact":"ghcr.io/bcgov-c/servicename:${PROJECT_TAG}","output": "./static"}]:',
  default: '',
  validate: (input) => {
    if (!input.trim()) {
      return true;
    }
    try {
      const parsed = JSON.parse(input);
      if (!Array.isArray(parsed)) {
        return 'OCI Artifacts must be a JSON array';
      }
      for (const item of parsed) {
        if (
          typeof item.artifact !== 'string' ||
          typeof item.output !== 'string'
        ) {
          return 'Each OCI Artifact must have "artifact" and "output" string properties';
        }
      }
      return true;
      // eslint-disable-next-line no-unused-vars
    } catch (e) {
      return 'Invalid JSON format for OCI Artifacts';
    }
  },
};
export const PROMPT_POM_ROOT: PromptQuestion = {
  type: 'input',
  name: 'pomRoot',
  message: 'Path to pom.xml (relative to service catalog root):',
  default: './',
};
export const PROMPT_NODE_PATTERN: PromptQuestion = {
  type: 'select',
  name: 'nodePattern',
  message: 'Node pattern:',
  choices: ['NPM', 'unknown'],
  default: 'NPM',
};
export const PROMPT_NODE_VERSION: PromptQuestion = {
  type: 'select',
  name: 'nodeVersion',
  message: 'Node.js version:',
  choices: ['22', '24'],
  default: '24',
};
export const PROMPT_JAVA_PATTERN: PromptQuestion = {
  type: 'select',
  name: 'javaPattern',
  message: 'Java pattern:',
  choices: ['SpringBoot', 'Tomcat', 'unknown'],
  default: 'SpringBoot',
};
export const PROMPT_JAVA_VERSION: PromptQuestion = {
  type: 'select',
  name: 'javaVersion',
  message: 'Java version:',
  choices: ['8', '11', '17', '21'],
  default: '8',
};
export const PROMPT_ARTIFACT_REPOSITORY_TYPE: PromptQuestion = {
  type: 'select',
  name: 'artifactRepositoryType',
  message: 'Artifact destination repository type:',
  choices: ['GitHubPackages', 'JFrogArtifactory'],
  default: 'GitHubPackages',
};
export const PROMPT_ARTIFACT_REPOSITORY_PATH: PromptQuestion = {
  type: 'input',
  name: 'artifactRepositoryPath',
  message: 'Artifact destination repository path:',
  default: (answers) => {
    switch (answers.artifactRepositoryType) {
      case 'JFrogArtifactory':
        return 'https://artifacts.developer.gov.bc.ca/artifactory/cc20-gen-maven-local';
      case 'GitHubPackages':
        return `https://maven.pkg.github.com/${answers.gitHubProjectSlug}`;
      default:
        return '';
    }
  },
};
export const PROMPT_DEPLOY_TYPE: PromptQuestion = {
  type: 'select',
  name: 'deployType',
  message: 'Deployment type',
  description: 'Select the type of application being deployed',
  choices: [
    { name: 'Node.js application', value: 'nodejs' },
    { name: 'Java/Tomcat application', value: 'tomcat' },
  ],
  default: 'nodejs',
  store: true,
};
export const PROMPT_TOOLS_BUILD_SECRETS: PromptQuestion = {
  type: 'input',
  name: 'toolsBuildSecrets',
  message: 'Tools secrets used with builds (comma-separated):',
  default: (answers) => {
    switch (answers.artifactRepositoryType) {
      case 'JFrogArtifactory':
        return TOOLS_DEFAULT_PROPERTIES;
      case 'GitHubPackages':
        return '';
      default:
        return '';
    }
  },
};
export const PROMPT_TOOLS_LOCAL_BUILD_SECRETS: PromptQuestion = {
  type: 'input',
  name: 'toolsLocalBuildSecrets',
  message: 'Local tools secrets used with builds (comma-separated):',
  default: (answers) => answers.toolsBuildSecrets ?? '',
};
export const PROMPT_MAVEN_BUILD_COMMAND: PromptQuestion = {
  type: 'input',
  name: 'mavenBuildCommand',
  message: 'Maven build arguments:',
};
const mavenModulePath =
  /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*)*$/;
export const PROMPT_MAVEN_ARTIFACT_MODULE: PromptQuestion = {
  type: 'input',
  name: 'mavenArtifactModule',
  message: 'Application Maven module path (blank uses the POM root):',
  default: '',
  validate: (input) =>
    (typeof input === 'string' &&
      (input === '' || mavenModulePath.test(input))) ||
    'Use a relative Maven module path without traversal or shell characters',
};
export const PROMPT_MAVEN_LIBRARY_MODULES: PromptQuestion = {
  type: 'input',
  name: 'mavenLibraryModules',
  message:
    'Maven library module paths to publish (comma-separated; blank uses existing behavior):',
  default: '',
  validate: (input) => {
    if (input === '') return true;
    if (typeof input !== 'string')
      return 'Use a comma-separated string of module paths';
    const modules = input.split(',').map((module) => module.trim());
    return (
      (modules.every((module) => mavenModulePath.test(module)) &&
        new Set(modules).size === modules.length) ||
      'Use unique, comma-separated relative module paths without traversal or shell characters'
    );
  },
};
export const PROMPT_MAVEN_MANUAL_SNAPSHOTS: PromptQuestion = {
  type: 'confirm',
  name: 'mavenPublishManualSnapshots',
  message: 'Publish Maven snapshots when manually building a branch:',
  default: false,
  validate: (input) => typeof input === 'boolean' || 'Use true or false',
};
export const PROMPT_MAVEN_PR_SNAPSHOTS: PromptQuestion = {
  type: 'confirm',
  name: 'mavenPublishPrSnapshots',
  message: 'Publish Maven snapshots on pushes to same-repository PRs:',
  default: false,
  validate: (input) => typeof input === 'boolean' || 'Use true or false',
};
export const PROMPT_DEPLOY_JASPER_REPORTS: PromptQuestion = {
  type: 'confirm',
  name: 'deployJasperReports',
  message: 'Deploy Jasper Reports:',
  default: false,
};
export const PROMPT_JASPER_PROJECT_NAME: PromptQuestion = {
  type: 'input',
  name: 'jasperProjectName',
  message: 'Jasper Project Name:',
};
export const PROMPT_JASPER_SERVICE_NAME: PromptQuestion = {
  type: 'input',
  name: 'jasperServiceName',
  message: 'Jasper Service Name:',
};
export const PROMPT_JASPER_SOURCE_PATH: PromptQuestion = {
  type: 'input',
  name: 'jasperSourcePath',
  message: 'Jasper source path:',
  default: '{{ playbook_dir }}/../src',
};
export const PROMPT_JASPER_SERVER_INSTANCE: PromptQuestion = {
  type: 'input',
  name: 'jasperServerInstance',
  message: 'Jasper Reports server instance:',
  default: 'JCRS',
};
export const PROMPT_JASPER_ADDITIONAL_DATA_SOURCES: PromptQuestion = {
  type: 'input',
  name: 'jasperAdditionalDataSources',
  message: 'Additional Jasper Reports data sources:',
  default: '',
};
export const PROMPT_JASPER_PAUSE_SECONDS: PromptQuestion = {
  type: 'input',
  name: 'jasperPauseSeconds',
  message: 'Pause seconds for Jasper Reports deployment:',
  default: 30,
};
export const PROMPT_TOMCAT_CONTEXT: PromptQuestion = {
  type: 'input',
  name: 'tomcatContext',
  message: 'Tomcat Context (e.g. ext#results):',
};
export const PROMPT_USE_ALT_APP_DIR_NAME: PromptQuestion = {
  type: 'confirm',
  name: 'useAltAppDirName',
  message: 'Use alternative webapp directory:',
  default: false,
};
export const PROMPT_ALT_APP_DIR_NAME: PromptQuestion = {
  type: 'input',
  name: 'altAppDirName',
  message: 'Alternative webapp directory name:',
  default: '',
};
export const PROMPT_ADD_WEBADE_CONFIG: PromptQuestion = {
  type: 'confirm',
  name: 'addWebadeConfig',
  message: 'Add Webade configuration:',
  default: false,
};
export const PROMPT_ADD_LOG4J2_CONFIG = {
  type: 'confirm',
  name: 'addLog4j2Config',
  message: 'Add log4j2 configuration:',
  default: true,
};
export const PROMPT_ADD_TOMCAT_CONTEXT: PromptQuestion = {
  type: 'confirm',
  name: 'addTomcatContext',
  message: 'Add tomcat context:',
  default: true,
};
export const PROMPT_CREATE_DATA_TMP_DIR: PromptQuestion = {
  type: 'confirm',
  name: 'createDataTmpDir',
  message: 'Create data temp dir:',
  default: false,
};

export const PROMPT_AUTO_DEPLOY_EPHEMERAL: PromptQuestion = {
  type: 'confirm',
  name: 'autoDeployEphemeral',
  message:
    'Automatically deploy an ephemeral instance on feature pull requests targeting main?',
  default: false,
};

export const PROMPT_INTENTION_USER: PromptQuestion = {
  type: 'input',
  name: 'intentionUser',
  message: 'Intention user:',
  default: '',
};

export const PROMPT_SYNC_SECRET_ENABLED: PromptQuestion = {
  type: 'confirm',
  name: 'syncSecretEnabled',
  message: 'Enable vault secret sync to OpenShift secrets:',
  default: false,
};

export const PROMPT_SYNC_VAULT_PATHS: PromptQuestion = {
  type: 'input',
  name: 'syncVaultPaths',
  message:
    'Vault secret paths to sync (comma-separated, use dev path in vault as pattern):',
  default: '',
  when: (answers) => !!answers.syncSecretEnabled,
};

export const PROMPT_SYNC_SECRET_NAMES: PromptQuestion = {
  type: 'input',
  name: 'syncSecretNames',
  message:
    'OpenShift secret names to create/update (comma-separated, must match vault paths count):',
  default: '',
  when: (answers) => !!answers.syncSecretEnabled,
};

export const PROMPT_OCP_KNOX_CRON_SCHEDULE: PromptQuestion = {
  type: 'input',
  name: 'ocpKnoxCronSchedule',
  message: 'CronJob schedule (cron.schedule, e.g. "0 2 * * *" or "* * * * *"):',
  default: '0 2 * * *',
};

export const PROMPT_OCP_KNOX_SOURCE_SECRET_NAME: PromptQuestion = {
  type: 'input',
  name: 'ocpKnoxSourceSecretName',
  message: 'Source secret name holding the Broker JWT + role_id:',
  default: 'knox-secret',
};

export const PROMPT_OCP_KNOX_TARGET_SECRET_NAME: PromptQuestion = {
  type: 'input',
  name: 'ocpKnoxTargetSecretName',
  message: 'Target secret name for the provisioned secret_id:',
  default: 'knox-secret',
};

export const PROMPT_OCP_KNOX_SYNC_SCHEDULE: PromptQuestion = {
  type: 'input',
  name: 'ocpKnoxSyncSchedule',
  message:
    'Secret sync schedule (sync.schedule, empty = one-time Job, e.g. "0 3 * * *"):',
  default: '',
  when: (answers) => !!answers.syncSecretEnabled,
};

export const PROMPT_OCP_KNOX_SYNC_SOURCE_SECRET_NAME: PromptQuestion = {
  type: 'input',
  name: 'ocpKnoxSyncSourceSecretName',
  message:
    'Sync login source secret name (optional; defaults to the target Secret):',
  default: '',
  when: (answers) => !!answers.syncSecretEnabled,
};

export const PROMPT_CUSTOM_RUNNER: PromptQuestion = {
  type: 'input',
  name: 'customRunner',
  message: 'Custom GitHub Actions runner:',
  default: 'group: Larger Runners - OpenShift Static-IP',
};

export const PROMPT_TO_USAGE: Record<
  string,
  { description: string; example?: string }
> = {
  locationTargets: {
    description:
      'A comma-separated list of paths that this location file points to.',
    example:
      'src/services/catalog-info.yaml,src/website/catalog-info.yaml,src/libraries/catalog-info.yaml',
  },
  projectName: {
    description:
      'Lowercase kebab-case name that uniquely identifies the project',
    example: 'my-awesome-project',
  },
  serviceName: {
    description:
      'Lowercase kebab-case name that uniquely indentifies the service. Should start with project, have an optional descriptor and end with an artifact identifier.',
    example: 'super-project-backend-war',
  },
  description: {
    description: 'A short description of the service',
  },
  title: {
    description: 'A short human readable title for the service',
  },
  type: {
    description: 'The type of service (e.g. service, website, library)',
  },
  apiName: {
    description: 'Unique Backstage name for the API entity',
    example: 'artist-api',
  },
  apiDescription: {
    description: 'Optional summary of the API',
  },
  apiType: {
    description: 'Format of the API definition (e.g. openapi, asyncapi, grpc)',
    example: 'openapi',
  },
  apiLifecycle: {
    description: 'API lifecycle state (experimental, production, deprecated)',
    example: 'production',
  },
  apiOwner: {
    description:
      'Entity reference for the team or person responsible for the API',
    example: 'artist-relations-team',
  },
  apiSystem: {
    description: 'Optional entity reference for the system containing the API',
    example: 'artist-engagement-portal',
  },
  apiDefinition: {
    description:
      'Required YAML/JSON API definition, or a path to a definition file in the repository',
    example: 'openapi: "3.0.0"',
  },
  systemName: {
    description: 'Unique Backstage name for the System entity',
    example: 'artist-engagement-portal',
  },
  systemDescription: {
    description: 'Optional summary of the system',
  },
  systemOwner: {
    description:
      'Entity reference for the team or person responsible for the system',
    example: 'artist-relations-team',
  },
  systemDomain: {
    description:
      'Optional entity reference for the domain containing the system',
    example: 'artists',
  },
  systemType: {
    description: 'Optional type of the system',
    example: 'product',
  },
  lifecycle: {
    description:
      'The lifecycle of the service (e.g. experimental, production, deprecated)',
  },
  license: {
    description: 'The license of the service (e.g. Apache-2.0)',
  },
  owner: {
    description: 'The owner of the service (e.g. bcgov)',
  },
  ociArtifacts: {
    description: 'A JSON array of OCI artifact references to include in build',
    example:
      '[{"artifact": "ghcr.io/bcgov-c/servicename:${PROJECT_TAG}", "output": "./static"}]',
  },
  tags: {
    description:
      'Comma-separated list of tags for categorizing and searching components',
    example: 'java, api, backend, microservice',
  },
  gitHubProjectSlug: {
    description:
      'The GitHub slug of the service. If not provided, will be auto-detected from the git remote URL',
    example: 'bcgov-c/edqa-war',
  },
  instanceEnv: {
    description: `Deployed environment. One of ${STANDARD_ENVIRONMENTS.join(', ')}. Stored as metadata.links[].env on an entry whose type is "instance".`,
    example: 'production',
  },
  instanceName: {
    description:
      'Optional link title; defaults to the environment. Use distinct titles for multiple instances in one environment. Stored as metadata.links[].title.',
    example: 'blue',
  },
  instanceUrl: {
    description:
      'Required absolute URL of the instance. Stored as metadata.links[].url.',
    example: 'https://app.example.gov.bc.ca',
  },
  clientId: {
    description:
      'The client ID of the Broker account to use. Leave blank to use manually set BROKER_JWT secret.',
  },
  syncSecretEnabled: {
    description:
      'Whether to enable the optional application-secret synchronization job; written to common.yaml.',
  },
  syncVaultPaths: {
    description:
      'Comma-separated Vault paths; the first path segment is changed to dev, test, or prod for each environment.',
    example: 'dev/secret/data/myapp/config',
  },
  syncSecretNames: {
    description:
      'Comma-separated OpenShift Secret names corresponding to the Vault paths.',
    example: 'myapp-config-secret',
  },
  customRunner: {
    description:
      'Custom GitHub Actions runner used to query services hosted on OpenShift',
    example: 'ubuntu-latest',
  },
  unitTestsPath: {
    description:
      'The path to the unit tests (e.g. .github/workflows/test.yaml)',
  },
  nodeVersion: {
    description:
      'The Node.js version to use for building and deploying the Node.js project. This will be used in the GitHub Actions workflow.',
    example: '24',
  },
  postDeployTestsPath: {
    description:
      'The path to the post deploy tests (e.g. .github/workflows/postDeploy.yaml)',
  },
  autoDeployEphemeral: {
    description:
      'Whether to automatically deploy an ephemeral instance on feature pull requests targeting main',
    example: 'true',
  },
  schemaName: {
    description:
      'Comma-separated list of schema name(s) to use (e.g. my_schema)',
  },
  schemaMigrationTool: {
    description:
      'The tool to use for schema migrations (e.g. manual, flyway, liquibase). If a supported tool is choosen, additional guidelines provided',
  },
  schemaMigrationType: {
    description:
      'The type of schema migration to use (e.g. oracle, mongodb, postgressql, etc.)',
  },
  schemaMigrationBasePath: {
    description: 'The base path for the schema migrations',
  },
  publishArtifactSuffix: {
    description:
      'A space separated list with the first used as the overall checksum.',
    example: 'dist node_modules package.json package-lock.json',
  },
  publishBaseDirectory: {
    description: 'The base directory for published artifacts.',
    example: 'dist',
  },
  javaPattern: {
    description:
      'The development pattern used for the service. If not unknown, this will be used to provide development and deployment workflows.',
    example: 'SpringBoot',
  },
  javaVersion: {
    description:
      'The Java version to use for building and deploying the Maven project. This will be used in the GitHub Actions workflow.',
    example: '11',
  },
  deployOnPrem: {
    description: 'Whether to deploy on-prem or not',
  },
  deploymentConfigPaths: {
    description:
      'A comma-separated list of paths to deployment configuration files (e.g. playbooks)',
  },
  playbookPath: {
    description: 'The path to the playbook (e.g. ./playbooks/).',
  },
  artifactSrc: {
    description:
      'Where deployment artifacts are sourced from: current repository, public GitHub, or private Artifactory.',
    example: 'repo',
  },
  pomRoot: {
    description: 'The path to the pom.xml file',
    example: './',
  },
  artifactRepositoryType: {
    description: 'The artifact destination repository type',
    example: 'GitHubPackages',
  },
  artifactRepositoryPath: {
    description: 'The artifact destination repository path',
  },
  deployType: {
    description: 'OCI Artifact type to deploy',
  },
  mavenBuildCommand: {
    description: 'Arguments to pass to mvn',
    example: 'clean deploy',
  },
  mavenArtifactModule: {
    description:
      'Application module path under the POM root, used for OCI artifact metadata and output selection. Blank preserves root-POM behavior.',
    example: 'api-rest-endpoints',
  },
  mavenLibraryModules: {
    description:
      'Module paths under the POM root to publish with its parent POM to GitHub Packages. Blank preserves existing publishing behavior unless snapshots are enabled for a library.',
    example: 'api-rest-client,api-rest-common,model',
  },
  mavenPublishManualSnapshots: {
    description:
      'Publish on manual branch builds and use the default snapshot version for all non-release builds.',
    example: 'true',
  },
  mavenPublishPrSnapshots: {
    description:
      'Publish the default snapshot on pushes to same-repository pull requests targeting main.',
    example: 'true',
  },
  toolsBuildSecrets: {
    description: 'Tools secrets used with builds (comma-separated)',
    example: TOOLS_DEFAULT_PROPERTIES,
  },
  toolsLocalBuildSecrets: {
    description: 'Local tools secrets used with builds (comma-separated)',
    example: TOOLS_DEFAULT_PROPERTIES,
  },
  deployJasperReports: {
    description: 'Whether to deploy Jasper Reports or not',
  },
  jasperProjectName: {
    description: 'The Jasper project name to use (e.g. jasper-project)',
  },
  jasperServiceName: {
    description:
      'The Jasper service name to use (e.g. jasper-project-backend-war)',
  },
  jasperSourcePath: {
    description:
      'The relative path to the jasper source (e.g. {{ playbook_dir }}/../src)',
  },
  jasperServerInstance: {
    description: 'The Jasper server instance to use (e.g. JCRS, JRS, etc.)',
  },
  jasperAdditionalDataSources: {
    description: '(Optional) Additional data sources for Jasper',
  },
  jasperPauseSeconds: {
    description:
      'The number of seconds to pause before requesting import status',
  },
  tomcatContext: {
    description: 'The Tomcat context to use (e.g. ext#results).',
    example: 'ext#results',
  },
  useAltAppDirName: {
    description: 'Whether to use an alternative webapp directory name or not',
  },
  altAppDirName: {
    description:
      'The alternative webapp directory name to use (e.g. jasper-project)',
  },
  addWebadeConfig: {
    description: 'Whether to add Webade configuration or not',
  },
  addLog4j2Config: {
    description: 'Whether to add log4j2 configuration or not',
  },
  addTomcatContext: {
    description: 'Whether to add tomcat context or not',
  },
  createDataTmpDir: {
    description: 'Whether to create data temp directory or not',
  },
  intentionUser: {
    description: 'The intention user for the service',
    example: 'mbystedt@azureidir',
  },
  ocpKnoxCronSchedule: {
    description:
      'The shared provisioning CronJob schedule written to common.yaml (cron.schedule).',
    example: '0 2 * * *',
  },
  ocpKnoxSourceSecretName: {
    description:
      'The source Secret name holding the Broker JWT and role_id (sourceSecret.name).',
    example: 'knox-secret',
  },
  ocpKnoxTargetSecretName: {
    description:
      'The target Secret name for the provisioned secret_id (targetSecret.name).',
    example: 'knox-secret',
  },
  ocpKnoxSyncSchedule: {
    description:
      'The shared application-secret sync schedule; empty creates a one-time Job.',
    example: '0 3 * * *',
  },
  ocpKnoxSyncSourceSecretName: {
    description:
      'Optional source Secret used by the sync job to log in; defaults to the target Secret.',
    example: 'knox-secret',
  },
};

function nle(str: string, type: string): string {
  return '\n  ' + chalk.dim(type + ': ' + str);
}

export function getPromptToUsage(question: PromptQuestion): string {
  const usage = PROMPT_TO_USAGE[question.name];
  const path = propRecord[question.name];
  return (
    `${chalk.bold(question.message)} (key: ${question.name})
    Description: ${usage?.description ?? 'unknown'}` +
    (path && isDocumentProp(path)
      ? `\n    Backstage: ${path.path.join('.')}`
      : '') +
    (usage?.example ? `\n    Example: ${usage?.example}` : '') +
    '\n'
  );
}

export function getPromptToLongMessage(question: PromptQuestion): string {
  const path = propRecord[question.name];
  return (
    chalk.bold(question.message) +
    (isDocumentProp(path) ? nle(path.path.join('.'), 'Backstage') : '') +
    '\n❯'
  );
}
