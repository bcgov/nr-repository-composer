import chalk from 'chalk';
import * as fs from 'node:fs';
import path from 'path';
import { BaseGenerator } from '../util/base-generator.js';
import { BackstageStorage } from '../util/backstage.storage.js';
import { BACKSTAGE_KIND_LOCATION } from '../util/yaml.js';
import {
  destinationGitPath,
  isMonoRepo,
  relativeGitPath,
} from '../util/git.js';
import { makeWorkflowBuildPublishPath } from '../util/github.js';

import {
  PROMPT_PROJECT,
  PROMPT_SERVICE,
  PROMPT_ARTIFACT_REPOSITORY_TYPE,
  PROMPT_ARTIFACT_REPOSITORY_PATH,
  PROMPT_CLIENT_ID,
  PROMPT_DEPLOY_ON_PREM,
  PROMPT_JAVA_PATTERN,
  PROMPT_JAVA_VERSION,
  PROMPT_LICENSE,
  PROMPT_GITHUB_PROJECT_SLUG,
  PROMPT_MAVEN_BUILD_COMMAND,
  PROMPT_OCI_ARTIFACTS,
  PROMPT_PUBLISH_ARTIFACT_SUFFIX,
  PROMPT_PUBLISH_BASE_DIRECTORY,
  PROMPT_POM_ROOT,
  PROMPT_REACTOR_PATTERN,
  PROMPT_REACTOR_POM,
  PROMPT_REACTOR_DEPENDENCIES,
  PROMPT_TOOLS_BUILD_SECRETS,
  PROMPT_TOOLS_LOCAL_BUILD_SECRETS,
  PROMPT_TYPE,
  PROMPT_UNIT_TESTS_PATH,
  PROMPT_CUSTOM_RUNNER,
} from '../util/prompts.js';
import { copyCommonBuildWorkflows, rmIfExists } from '../util/copyworkflows.js';
import { writeJavaMavenFiles } from '../util/pd-helpers.js';
import { OPTION_HEADLESS } from '../util/options.js';

export function suggestReactorPom(
  catalogDir: string,
  componentPomRoot: string,
  repositoryRoot: string,
): string | undefined {
  const componentDir = path.resolve(catalogDir, componentPomRoot);
  const root = path.resolve(repositoryRoot);
  let directory = path.dirname(componentDir);
  while (directory === root || directory.startsWith(`${root}${path.sep}`)) {
    const pom = path.join(directory, 'pom.xml');
    if (fs.existsSync(pom)) return path.relative(catalogDir, pom) || 'pom.xml';
    if (directory === root) break;
    directory = path.dirname(directory);
  }
  const componentPom = path.join(componentDir, 'pom.xml');
  return fs.existsSync(componentPom)
    ? path.relative(catalogDir, componentPom) || 'pom.xml'
    : undefined;
}

export function validateReactorAnswers(
  answers: Record<string, unknown>,
  catalogDir: string,
  repositoryRoot: string,
): void {
  if (typeof answers.reactorPattern !== 'boolean') {
    throw new Error('reactorPattern must be a boolean');
  }
  if (!answers.reactorPattern) return;
  if (
    typeof answers.reactorPom !== 'string' ||
    !answers.reactorPom.trim() ||
    path.isAbsolute(answers.reactorPom)
  ) {
    throw new Error('reactorPom must be a relative path to a reactor POM');
  }
  if (
    answers.reactorDependencies !== 'selected-only' &&
    answers.reactorDependencies !== 'also-make'
  ) {
    throw new Error('Choose reactorDependencies: selected-only or also-make');
  }
  if (typeof answers.mavenBuildCommand !== 'string') {
    throw new Error('mavenBuildCommand is required for a reactor build');
  }
  const commandArgs = answers.mavenBuildCommand.trim().split(/\s+/);
  if (
    commandArgs.some((arg) =>
      /^(?:--file(?:=|$)|-f|--projects(?:=|$)|-pl|--also-make(?:-dependents)?$|-am(?:d)?$|--resume-from(?:=|$)|-rf)/.test(
        arg,
      ),
    )
  ) {
    throw new Error(
      'Reactor builds select the POM and project; remove project-selection arguments from mavenBuildCommand',
    );
  }
  if (
    answers.type !== 'library' &&
    commandArgs.some((arg) =>
      /^(?:deploy|deploy:.*|org\.apache\.maven\.plugins:maven-deploy-plugin:.*)$/.test(
        arg,
      ),
    )
  ) {
    throw new Error('A reactor service must not deploy Maven artifacts');
  }
  if (typeof answers.pomRoot !== 'string' || path.isAbsolute(answers.pomRoot)) {
    throw new Error('pomRoot must be relative to the component catalog');
  }
  const root = path.resolve(repositoryRoot);
  const realRoot = fs.realpathSync(root);
  for (const [name, file] of [
    ['reactorPom', path.resolve(catalogDir, answers.reactorPom)],
    ['component POM', path.resolve(catalogDir, answers.pomRoot, 'pom.xml')],
  ]) {
    const relative = path.relative(root, file);
    if (
      relative.startsWith(`..${path.sep}`) ||
      relative === '..' ||
      path.isAbsolute(relative) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile() ||
      path.relative(realRoot, fs.realpathSync(file)).startsWith(`..${path.sep}`)
    ) {
      throw new Error(`${name} must be an existing file inside the repository`);
    }
  }
}

const questions = [
  PROMPT_PROJECT,
  PROMPT_SERVICE,
  PROMPT_TYPE,
  PROMPT_LICENSE,
  PROMPT_CLIENT_ID,
  PROMPT_GITHUB_PROJECT_SLUG,
  PROMPT_JAVA_VERSION,
  PROMPT_JAVA_PATTERN,
  PROMPT_POM_ROOT,
  PROMPT_REACTOR_PATTERN,
  {
    ...PROMPT_REACTOR_POM,
    default: (answers) =>
      suggestReactorPom(
        process.cwd(),
        answers.pomRoot,
        destinationGitPath('.'),
      ),
  },
  PROMPT_REACTOR_DEPENDENCIES,
  PROMPT_OCI_ARTIFACTS,
  {
    ...PROMPT_PUBLISH_ARTIFACT_SUFFIX,
    default: '.',
    when: (answers) => answers.type !== 'library',
  },
  {
    ...PROMPT_PUBLISH_BASE_DIRECTORY,
    when: (answers) => answers.type !== 'library',
  },
  PROMPT_UNIT_TESTS_PATH,
  PROMPT_ARTIFACT_REPOSITORY_TYPE,
  PROMPT_ARTIFACT_REPOSITORY_PATH,
  PROMPT_TOOLS_BUILD_SECRETS,
  PROMPT_TOOLS_LOCAL_BUILD_SECRETS,
  PROMPT_CUSTOM_RUNNER,
  {
    ...PROMPT_MAVEN_BUILD_COMMAND,
    default: (answers) =>
      `--batch-mode -Dmaven.test.skip=true -Pgithub clean ${answers.type !== 'library' ? 'package' : 'deploy'}`,
  },
];

export function isMavenMonorepo(
  subdirectory: boolean,
  catalog: BackstageStorage,
): boolean {
  return (
    subdirectory ||
    (catalog.getPath('mavenMonorepoHandoff') === true &&
      catalog.kindDocs(BACKSTAGE_KIND_LOCATION).length > 0)
  );
}

/**
 * Generate the CI workflow and NR Broker intention files needed for Java/Tomcat Maven builds in GitHub
 */
export default class extends BaseGenerator {
  constructor(args, opts) {
    super(args, opts);
    this._nrsayConfig = {
      title: 'NR GitHub Maven Build and Publish Generator',
      subtitle:
        'Create workflow and NR Broker intention files for GitHub Maven builds',
      links: [
        [
          'Generator',
          'https://github.com/bcgov/nr-repository-composer/blob/main/README.md#github-maven-build-gh-maven-build',
        ],
        ['Documentation', 'https://github.com/bcgov/nr-polaris-collection'],
        ['Documentation', 'https://github.com/bcgov/nr-polaris-pipelines'],
      ],
    };
    this._questions = questions;
  }

  _prePrompt() {
    const removedProps = this.backstageConfig.processDeprecated();
    this.showGeneratorDeprecationWarning =
      removedProps.indexOf(PROMPT_DEPLOY_ON_PREM.name) !== -1;
    if (
      this.options[OPTION_HEADLESS.name] &&
      this.backstageConfig.get('reactorPattern') === undefined
    ) {
      this.backstageConfig.set('reactorPattern', false);
    }
  }

  _postPrompt() {
    validateReactorAnswers(
      this.answers,
      this.destinationPath(),
      destinationGitPath('.'),
    );
  }

  async prompting() {
    return super.prompting();
  }

  // Generate GitHub workflows and NR Broker intention files
  writingWorkflow() {
    const relativePath = relativeGitPath();
    const mavenMonorepo = isMavenMonorepo(isMonoRepo(), this.backstageConfig);
    const hasBrokerClientId = Boolean(this.answers.clientId.trim());
    const brokerJwt = this.answers.clientId.trim()
      ? `broker-jwt:${this.answers.clientId.trim()}`.replace(
          /[^a-zA-Z0-9_]/g,
          '_',
        )
      : 'BROKER_JWT';
    const ociArtifacts = this.answers.ociArtifacts.trim()
      ? JSON.parse(this.answers.ociArtifacts.trim())
      : [];
    this.fs.copyTpl(
      this.templatePath('build-release.yaml'),
      destinationGitPath(
        makeWorkflowBuildPublishPath(this.answers.serviceName),
      ),
      {
        projectName: this.answers.projectName,
        serviceName: this.answers.serviceName,
        type: this.answers.type,
        hasBrokerClientId,
        brokerJwt,
        artifactoryProject: '',
        artifactRepositoryType: this.answers.artifactRepositoryType,
        artifactRepositoryPath: this.answers.artifactRepositoryPath,
        license: this.answers.license,
        pomRoot: this.answers.pomRoot,
        componentPomPath: path.join(
          relativePath,
          this.answers.pomRoot,
          'pom.xml',
        ),
        reactorPattern: this.answers.reactorPattern,
        reactorPomPath: this.answers.reactorPattern
          ? path.join(relativePath, this.answers.reactorPom)
          : '',
        reactorDependencies: this.answers.reactorDependencies,
        javaVersion: this.answers.javaVersion,
        javaPattern: this.answers.javaPattern,
        unitTestsPath: this.answers.unitTestsPath,
        gitHubProjectSlug: this.answers.gitHubProjectSlug,
        relativePath,
        publishRelativePath: path.join(
          relativePath,
          this.answers.publishBaseDirectory || '.',
        ),
        publishDirectory: path.join(
          relativePath,
          this.answers.publishBaseDirectory || 'dist',
          (this.answers.publishArtifactSuffix || '.').split(' ')[0],
        ),
        isMonoRepo: mavenMonorepo,
        toolsBuildSecrets: this.answers.toolsBuildSecrets,
        mavenBuildCommand: this.answers.mavenBuildCommand,
        publishArtifactSuffix: this.answers.publishArtifactSuffix,
        toolsLocalBuildSecrets: this.answers.toolsLocalBuildSecrets,
        ociArtifacts,
        customRunner: this.answers.customRunner,
      },
    );
    copyCommonBuildWorkflows(this, {
      ...this.answers,
      packageArchitecture: 'jvm',
      packageType:
        this.answers.type !== 'library'
          ? 'application/vnd.oci.image.layer.v1.tar+gzip'
          : this.answers.javaPattern === 'Tomcat'
            ? 'war'
            : 'jar',
    });

    writeJavaMavenFiles(this);

    // Clean up old files if they exist (may remove in future)
    if (!mavenMonorepo) {
      rmIfExists(
        this,
        destinationGitPath('.github/workflows/build-release.yaml'),
      );
    }
    rmIfExists(this, destinationGitPath('.github/workflows/deploy.yaml'));
    rmIfExists(this, destinationGitPath('.github/workflows/run-deploy.yaml'));
  }

  writingBackstage() {
    super.writingBackstage();
  }

  end() {
    super.end();
    if (this.showGeneratorDeprecationWarning) {
      this.log(
        chalk.yellow.bold('⚠️ Notice:') +
          chalk.yellow(
            ' This generator no longer handles deployments.\n' +
              '   Please use generator ' +
              chalk.cyan('gh-oci-deploy-onprem') +
              ' to update your deployment configuration.\n',
          ),
      );
    }
  }
}
