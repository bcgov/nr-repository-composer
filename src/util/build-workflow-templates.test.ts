import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ejs from 'ejs';
import { parse as parseYaml } from 'yaml';

const buildTemplates = [
  'src/gh-nodejs-build/templates/build-release.yaml',
  'src/gh-maven-build/templates/build-release.yaml',
  'src/gh-docker-build/templates/build-release.yaml',
];

const templateData = {
  projectName: 'demo',
  serviceName: 'demo',
  type: 'service',
  brokerJwt: 'broker_jwt_demo',
  hasBrokerClientId: true,
  license: 'Apache-2.0',
  isMonoRepo: false,
  unitTestsPath: '',
  relativePath: '',
  publishRelativePath: '',
  nodeVersion: '24',
  publishArtifactSuffix: 'dist',
  publishDirectory: 'dist',
  pomRoot: '',
  reactorPattern: false,
  reactorPomPath: '',
  reactorDependencies: 'selected-only',
  javaVersion: '17',
  mavenBuildCommand: 'verify',
  ociArtifacts: [],
  customRunner: 'ubuntu-latest',
  toolsBuildSecrets: '',
};

describe('deployment config Broker availability', () => {
  const workflow = parseYaml(
    ejs.render(
      fs.readFileSync(
        path.resolve('src/util/gh-workflow-template/build-dc.yaml'),
        'utf8',
      ),
      {
        brokerJwt: 'token',
        customRunner: 'ubuntu-latest',
        deploymentConfigPaths: 'playbooks',
        deployType: 'tomcat',
        gitHubProjectSlug: 'example/repo',
        services: [{ serviceName: 'api', tokenEnvVar: 'TOKEN_0' }],
      },
    ),
  );
  const steps = workflow.jobs['build-dc'].steps;

  it.each([
    ['', '200', 0, 'false'],
    ['test-token', '200', 0, 'true'],
    ['test-token', '204', 0, 'true'],
    ['test-token', '401', 22, 'false'],
    ['test-token', '302', 0, 'false'],
    ['test-token', '000', 7, 'false'],
  ])(
    'checks token=%s HTTP=%s curl exit=%i',
    (token, httpStatus, curlExit, enabled) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-broker-'));
      try {
        const outputPath = path.join(directory, 'output');
        const calledPath = path.join(directory, 'curl-called');
        fs.writeFileSync(
          path.join(directory, 'curl'),
          '#!/bin/sh\necho called > "$CALLED_PATH"\nprintf "%s" "$MOCK_HTTP_STATUS"\nexit "$MOCK_CURL_EXIT"\n',
          { mode: 0o755 },
        );
        const result = spawnSync(
          'bash',
          ['-e', '-c', steps.find((step) => step.id === 'broker').run],
          {
            env: {
              ...process.env,
              PATH: `${directory}:${process.env.PATH}`,
              BROKER_JWT: token,
              BROKER_URL: 'https://broker.example.test',
              GITHUB_OUTPUT: outputPath,
              CALLED_PATH: calledPath,
              MOCK_HTTP_STATUS: httpStatus,
              MOCK_CURL_EXIT: String(curlExit),
            },
            encoding: 'utf8',
          },
        );
        expect(result.status).toBe(0);
        expect(fs.readFileSync(outputPath, 'utf8').trim()).toBe(
          `enabled=${enabled}`,
        );
        expect(fs.existsSync(calledPath)).toBe(Boolean(token));
        expect(result.stdout.includes('::warning::')).toBe(enabled === 'false');
        if (enabled === 'false') {
          expect(result.stdout).toContain('skipping deployment config');
        }
        expect(result.stdout).not.toContain('test-token');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('only builds and publishes when Broker is available', () => {
    for (const name of [
      'Set version',
      'Set build output parameters',
      'Build intention',
      'Open intention',
      'Start action api',
      'Setup ORAS',
      'Get deploy config path and type',
      'Push deployment config to registry',
      'Send build info',
      'Resolve package link',
    ]) {
      expect(steps.find((step) => step.name === name).if).toBe(
        "${{ steps.broker.outputs.enabled == 'true' }}",
      );
    }
  });

  it('reports the skip without linking to an existing package', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-summary-'));
    try {
      const summaryPath = path.join(directory, 'summary');
      const step = steps.find(
        (item) => item.name === 'Generate deployment config summary',
      );
      const result = spawnSync('bash', ['-e', '-c', step.run], {
        env: {
          ...process.env,
          BROKER_ENABLED: 'false',
          PACKAGE_URL: 'https://example.test/old-package',
          GITHUB_STEP_SUMMARY: summaryPath,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      const summary = fs.readFileSync(summaryPath, 'utf8');
      expect(summary).toContain('publication skipped');
      expect(summary).not.toContain('old-package');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('reports the published package when Broker is available', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-summary-'));
    try {
      const summaryPath = path.join(directory, 'summary');
      const step = steps.find(
        (item) => item.name === 'Generate deployment config summary',
      );
      const result = spawnSync('bash', ['-e', '-c', step.run], {
        env: {
          ...process.env,
          BROKER_ENABLED: 'true',
          PACKAGE_URL: 'https://example.test/new-package',
          PROJECT_TAG: 'd1.0.0',
          GITHUB_STEP_SUMMARY: summaryPath,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      const summary = fs.readFileSync(summaryPath, 'utf8');
      expect(summary).toContain('https://example.test/new-package');
      expect(summary).toContain('d1.0.0');
      expect(summary).not.toContain('publication skipped');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('deployment config summary', () => {
  it('prints summary values without executing shell syntax in them', () => {
    const template = fs.readFileSync(
      path.resolve('src/util/gh-workflow-template/build-dc.yaml'),
      'utf8',
    );
    const workflow = parseYaml(
      ejs.render(template, {
        brokerJwt: 'token',
        customRunner: 'ubuntu-latest',
        deploymentConfigPaths: 'playbooks',
        deployType: 'tomcat',
        gitHubProjectSlug: 'example/repo',
        services: [],
      }),
    );
    const step = workflow.jobs['build-dc'].steps.find(
      (item) => item.name === 'Generate deployment config summary',
    );
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'summary-test-'));
    try {
      const summaryPath = path.join(directory, 'summary');
      const names = [
        'PROJECT_TAG',
        'PACKAGE_URL',
        'DEPLOY_TYPE',
        'DEPLOY_CONFIG_PATH',
        'ARTIFACT_SHA256',
        'ARTIFACT_SIZE',
      ];
      const values: Record<string, string> = Object.fromEntries(
        names.map((name) => [
          name,
          `$(touch ${path.join(directory, `${name}-executed`)})`,
        ]),
      );
      const script = step.run.replace(
        /\$\{\{\s*env\.(\w+)\s*\}\}/g,
        (_match, name: string) => values[name],
      );
      const result = spawnSync('bash', ['-c', script], {
        env: {
          ...process.env,
          ...values,
          BROKER_ENABLED: 'true',
          GITHUB_STEP_SUMMARY: summaryPath,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      const summary = fs.readFileSync(summaryPath, 'utf8');
      for (const name of names) {
        expect(fs.existsSync(path.join(directory, `${name}-executed`))).toBe(
          false,
        );
        expect(summary).toContain(values[name]);
      }
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe.each(buildTemplates)('%s', (templatePath) => {
  it('keeps failed tests, failed preflight, and cancellations blocking the build', () => {
    const workflow = parseYaml(
      ejs.render(fs.readFileSync(path.resolve(templatePath), 'utf8'), {
        ...templateData,
        unitTestsPath: './.github/workflows/test.yaml',
      }),
    );
    expect(workflow.jobs['build-publish'].needs).toEqual(['preflight', 'test']);
    expect(workflow.jobs['build-publish'].if).toBe(
      "${{ needs.preflight.outputs.can_rebuild == 'true' }}",
    );
  });

  it.each([true, false])(
    'uses runtime secret checks with a configured Client ID=%s',
    (hasBrokerClientId) => {
      const workflow = parseYaml(
        ejs.render(fs.readFileSync(path.resolve(templatePath), 'utf8'), {
          ...templateData,
          hasBrokerClientId,
        }),
      );
      const expectedToken = hasBrokerClientId
        ? '${{ secrets.broker_jwt_demo }}'
        : '';
      expect(workflow.env.BROKER_JWT).toBe(expectedToken);
      expect(workflow.jobs.preflight.secrets.token).toBe(expectedToken);
      expect(workflow.jobs['build-publish'].env.BROKER_ENABLED).toBe(
        '${{ needs.preflight.outputs.broker_enabled }}',
      );
      const steps = workflow.jobs['build-publish'].steps;
      for (const name of [
        'Build intention',
        'Open intention',
        'Echo intention ID for deploy job',
      ]) {
        expect(steps.find((step) => step.name === name).if).toBe(
          "${{ env.BROKER_ENABLED == 'true' }}",
        );
      }
      for (const name of [
        'Send build info',
        'Close intention',
        'Close intention (Failure)',
      ]) {
        expect(steps.find((step) => step.name === name).if).toContain(
          "env.BROKER_ENABLED == 'true'",
        );
      }
      expect(
        steps.find((step) => step.name === 'Open intention').with.broker_jwt,
      ).toBe('${{ env.BROKER_JWT }}');
      expect(
        steps.find((step) =>
          ['Build artifact', 'Build and push Docker image'].includes(step.name),
        ),
      ).toBeDefined();
    },
  );
});

describe.each(buildTemplates.slice(0, 2))(
  '%s runner selection',
  (templatePath) => {
    it.each([
      [
        'group: Larger Runners - OpenShift Static-IP',
        { group: 'Larger Runners - OpenShift Static-IP' },
      ],
      ['self-hosted', 'self-hosted'],
    ])(
      'selects %s only when preflight validates the token',
      (customRunner, expected) => {
        const workflow = parseYaml(
          ejs.render(fs.readFileSync(path.resolve(templatePath), 'utf8'), {
            ...templateData,
            customRunner,
          }),
        );
        const runner = workflow.jobs['build-publish']['runs-on'];
        expect(runner).toContain(
          "needs.preflight.outputs.broker_enabled == 'true'",
        );
        const choices = runner.match(/&& '(.+)' \|\| '(.+)'/);
        expect(JSON.parse(choices[1])).toEqual(expected);
        expect(JSON.parse(choices[2])).toBe('ubuntu-latest');
      },
    );
  },
);

describe('runtime Broker configuration', () => {
  const preflight = parseYaml(
    ejs.render(
      fs.readFileSync(
        path.resolve('src/util/gh-workflow-template/preflight.yaml'),
        'utf8',
      ),
      { brokerJwt: 'broker_jwt_demo' },
    ),
  );

  it.each([
    ['', 'build', 0, 'enabled=false', '::warning::'],
    ['test-token', 'build', 0, 'enabled=true', ''],
    ['', 'deploy', 1, '', '::error::'],
    ['test-token', 'deploy', 0, 'enabled=true', ''],
  ])(
    'handles secret=%s context=%s',
    (token, context, status, output, message) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'broker-check-'));
      try {
        const outputPath = path.join(directory, 'output');
        fs.writeFileSync(outputPath, '');
        const step = preflight.jobs['broker-config'].steps[0];
        expect(step.env.BROKER_JWT).toBe('${{ secrets.token }}');
        const result = spawnSync('bash', ['-e', '-c', step.run], {
          env: {
            ...process.env,
            BROKER_JWT: token,
            PREFLIGHT_CONTEXT: context,
            GITHUB_OUTPUT: outputPath,
          },
          encoding: 'utf8',
        });
        expect(result.status).toBe(status);
        expect(fs.readFileSync(outputPath, 'utf8').trim()).toBe(output);
        expect(result.stdout).toContain(message);
        if (!token) {
          expect(result.stdout).toContain(
            'Broker secret broker_jwt_demo is missing, empty, or unavailable to this workflow run',
          );
          expect(result.stdout).toContain(
            'If this is the wrong secret, change the Client ID',
          );
        }
        expect(result.stdout).not.toContain('test-token');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('gates Broker jobs on the runtime check and permits unrecorded tag builds', () => {
    expect(preflight.jobs['check-jwt'].needs).toBe('broker-config');
    expect(preflight.jobs['check-jwt'].if).toContain(
      "needs.broker-config.outputs.enabled == 'true'",
    );
    expect(preflight.jobs['check-release-package'].if).toContain(
      "needs.check-jwt.outputs.valid == 'true'",
    );
    const rebuildStep = preflight.jobs['set-check-outputs'].steps.find(
      (step) => step.id === 'set-can-rebuild',
    );
    expect(rebuildStep.env.BROKER_ENABLED).toBe(
      "${{ needs.check-jwt.outputs.valid == 'true' }}",
    );
    expect(rebuildStep.run).toContain('if [[ "$BROKER_ENABLED" == "false" ]]');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'broker-rebuild-'));
    try {
      const outputPath = path.join(directory, 'output');
      const result = spawnSync('bash', ['-e', '-c', rebuildStep.run], {
        env: {
          ...process.env,
          BROKER_ENABLED: 'false',
          GITHUB_OUTPUT: outputPath,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(fs.readFileSync(outputPath, 'utf8').trim()).toBe(
        'can_rebuild=true',
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('only tolerates token validation failures for builds, not deployment or other failed jobs', () => {
    expect(preflight.jobs['check-jwt'].with.allow_untracked_build).toBe(
      "${{ inputs.preflight_context == 'build' }}",
    );
    expect(preflight.on.workflow_call.outputs.broker_enabled.value).toBe(
      "${{ jobs.check-jwt.outputs.valid == 'true' }}",
    );
    const outputs = preflight.jobs['set-check-outputs'];
    expect(outputs.needs).toEqual([
      'broker-config',
      'check-jwt',
      'check-release-package',
    ]);
    expect(outputs.if).toContain('!cancelled()');
    expect(outputs.if).toContain("needs.check-jwt.result == 'success'");
    expect(outputs.if).toContain(
      "needs.check-release-package.result == 'success'",
    );
  });
});

describe('Broker token validation', () => {
  const workflow = parseYaml(
    ejs.render(
      fs.readFileSync(
        path.resolve('src/util/gh-workflow-template/check-token.yaml'),
        'utf8',
      ),
      { brokerJwt: 'broker_jwt_demo', customRunner: 'ubuntu-latest' },
    ),
  );
  const validation = workflow.jobs['check-jwt'].steps.find(
    (step) => step.id === 'validate',
  );

  it('continues only the validation step for builds and reports its actual outcome', () => {
    expect(workflow.on.workflow_call.inputs.allow_untracked_build.default).toBe(
      false,
    );
    expect(validation['continue-on-error']).toBe(
      '${{ inputs.allow_untracked_build }}',
    );
    expect(workflow.jobs['check-jwt'].outputs.valid).toBe(
      "${{ steps.validate.outcome == 'success' }}",
    );
    const warning = workflow.jobs['check-jwt'].steps.find(
      (step) => step.name === 'Warn about untracked build',
    );
    expect(warning.if).toContain("steps.validate.outcome == 'failure'");
    expect(warning.if).toContain('inputs.allow_untracked_build');
    expect(warning.if).toContain('!cancelled()');
    expect(warning.run).toContain('::warning::');
    expect(warning.run).toContain('Deployment still requires');
  });

  describe('Maven monorepo handoff', () => {
    it('validates catalog dependencies before deploying and stages every selected reactor project', () => {
      const group = parseYaml(
        ejs.render(
          fs.readFileSync(
            path.resolve('src/gh-maven-build/templates/build-release.yaml'),
            'utf8',
          ),
          {
            ...templateData,
            type: 'library',
            isMonoRepo: true,
            componentPomPath: 'client/pom.xml',
            reactorPattern: true,
            reactorPomPath: 'pom.xml',
            reactorDependencies: 'also-make',
            artifactRepositoryType: 'GitHubPackages',
            mavenBuildCommand:
              '--batch-mode --settings test-settings.xml -P test-profile clean deploy',
          },
        ),
      );
      const groupSteps = group.jobs['build-publish'].steps;
      const groupBuild = groupSteps.find(
        (step) => step.name === 'Publish library artifact',
      );
      const stage = groupSteps.find(
        (step) => step.name === 'Stage Maven artifact for this run',
      );
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'reactor-group-'),
      );
      try {
        fs.writeFileSync(path.join(directory, 'env.sh'), '');
        fs.writeFileSync(
          path.join(directory, 'mvnw'),
          `#!/bin/bash
case "$*" in
  *help:*) case "$*" in *"--settings test-settings.xml"*"-P test-profile"*) ;; *) echo "Missing discovery options" >&2; exit 1 ;; esac ;;
esac
case "$*" in
  *project.groupId*) echo example ;;
  *project.artifactId*) case "$*" in *missing/pom.xml*) echo missing ;; *parent/pom.xml*) echo parent ;; *) echo client ;; esac ;;
  *help:effective-pom*) for arg in "$@"; do case "$arg" in -Doutput=*) output="\${arg#-Doutput=}" ;; esac; done
  printf '<projects xmlns="http://maven.apache.org/POM/4.0.0"><project><groupId>example</groupId><artifactId>parent</artifactId><version>1.0</version></project><project><groupId>example</groupId><artifactId>client</artifactId><version>1.0</version></project></projects>' > "$output" ;;
  *) printf '%s\\n' "$@" > "$ARGS_FILE" ;;
esac
`,
          { mode: 0o755 },
        );
        const argsFile = path.join(directory, 'args');
        const env = {
          ...process.env,
          RUNNER_TEMP: directory,
          MAVEN_HANDOFF: 'true',
          PUBLISH_MAVEN: 'true',
          COMPONENT_POM: 'client/pom.xml',
          REACTOR_POM: 'pom.xml',
          GITHUB_REPOSITORY: 'bcgov/example',
          ARGS_FILE: argsFile,
        };
        const run = (poms: string) =>
          spawnSync('bash', ['-e', '-o', 'pipefail', '-c', groupBuild.run], {
            cwd: directory,
            env: { ...env, MAVEN_REACTOR_CATALOG_POMS: poms },
            encoding: 'utf8',
          });
        const rejected = run('["missing/pom.xml"]');
        expect(rejected.status).not.toBe(0);
        expect(rejected.stdout).toContain(
          'Cataloged reactor dependency is not selected',
        );
        expect(fs.existsSync(argsFile)).toBe(false);
        const accepted = run('["parent/pom.xml"]');
        expect(accepted.stderr).toBe('');
        expect(accepted.status).toBe(0);
        const args = fs.readFileSync(argsFile, 'utf8').trim().split('\n');
        expect(args).toEqual(expect.arrayContaining(['deploy', '--also-make']));
        for (const artifact of ['parent', 'client']) {
          const source = path.join(
            directory,
            'maven-repository/example',
            artifact,
            '1.0',
          );
          fs.mkdirSync(source, { recursive: true });
          fs.writeFileSync(path.join(source, `${artifact}.pom`), artifact);
        }
        const staged = spawnSync(
          'bash',
          ['-e', '-o', 'pipefail', '-c', stage.run],
          {
            cwd: directory,
            env,
            encoding: 'utf8',
          },
        );
        expect(staged.stderr).toBe('');
        expect(staged.status).toBe(0);
        for (const artifact of ['parent', 'client']) {
          expect(
            fs.readFileSync(
              path.join(
                directory,
                'maven-artifacts/example',
                artifact,
                '1.0',
                `${artifact}.pom`,
              ),
              'utf8',
            ),
          ).toBe(artifact);
        }
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it.each(['selected-only', 'also-make'])(
      'builds a service as OCI from the component POM with %s',
      (dependencies) => {
        const reactorWorkflow = parseYaml(
          ejs.render(
            fs.readFileSync(
              path.resolve('src/gh-maven-build/templates/build-release.yaml'),
              'utf8',
            ),
            {
              ...templateData,
              type: 'service',
              isMonoRepo: true,
              relativePath: 'module',
              pomRoot: '.',
              componentPomPath: 'module/pom.xml',
              reactorPattern: true,
              reactorPomPath: 'pom.xml',
              reactorDependencies: dependencies,
              artifactRepositoryType: 'GitHubPackages',
              mavenBuildCommand: 'clean package',
            },
          ),
        );
        const serviceBuild = reactorWorkflow.jobs['build-publish'].steps.find(
          (step) => step.name === 'Build artifact',
        );
        const directory = fs.mkdtempSync(
          path.join(os.tmpdir(), 'reactor-service-'),
        );
        try {
          fs.mkdirSync(path.join(directory, 'module/target'), {
            recursive: true,
          });
          fs.writeFileSync(
            path.join(directory, 'module/target/application-1.0.war'),
            '',
          );
          fs.writeFileSync(path.join(directory, 'env.sh'), '');
          fs.writeFileSync(
            path.join(directory, 'mvnw'),
            '#!/bin/bash\ncase "$*" in *project.groupId*) echo example ;; *) printf "%s\\n" "$@" > "$ARGS_FILE" ;; esac\n',
            { mode: 0o755 },
          );
          fs.writeFileSync(
            path.join(directory, 'unzip'),
            '#!/bin/sh\nexit 0\n',
            {
              mode: 0o755,
            },
          );
          const argsFile = path.join(directory, 'calls');
          const result = spawnSync(
            'bash',
            ['-e', '-o', 'pipefail', '-c', serviceBuild.run],
            {
              cwd: directory,
              env: {
                ...process.env,
                PATH: `${directory}:${process.env.PATH}`,
                RUNNER_TEMP: directory,
                MAVEN_HANDOFF: 'true',
                COMPONENT_POM: 'module/pom.xml',
                REACTOR_POM: 'pom.xml',
                ARTIFACT_ID: 'application',
                PROJECT_VERSION: '1.0',
                PACKAGE_TYPE: 'war',
                ARGS_FILE: argsFile,
              },
              encoding: 'utf8',
            },
          );
          expect(result.stderr).toBe('');
          expect(result.status).toBe(0);
          const args = fs.readFileSync(argsFile, 'utf8').trim().split('\n');
          expect(args).toContain('example:application');
          expect(args).toContain('package');
          expect(args).not.toContain('deploy');
          expect(args.includes('--also-make')).toBe(
            dependencies === 'also-make',
          );
          expect(
            reactorWorkflow.jobs['build-publish'].steps.find(
              (step) => step.name === 'Publish artifact',
            ),
          ).toBeDefined();
        } finally {
          fs.rmSync(directory, { recursive: true, force: true });
        }
      },
    );

    const workflow = parseYaml(
      ejs.render(
        fs.readFileSync(
          path.resolve('src/gh-maven-build/templates/build-release.yaml'),
          'utf8',
        ),
        {
          ...templateData,
          type: 'library',
          isMonoRepo: true,
          relativePath: 'libraries/model',
          componentPomPath: 'libraries/model/pom.xml',
          artifactRepositoryType: 'GitHubPackages',
          mavenBuildCommand: '--batch-mode clean deploy',
        },
      ),
    );
    const steps = workflow.jobs['build-publish'].steps;
    const build = steps.find(
      (step) => step.name === 'Publish library artifact',
    );

    it.each([
      ['selected-only', 'false', true, [['install']]],
      ['selected-only', 'true', true, [['deploy']]],
      ['also-make', 'false', true, [['install', '--also-make']]],
      ['also-make', 'true', true, [['deploy', '--also-make']]],
      ['also-make', 'false', false, [['deploy', '--also-make']]],
    ])(
      'runs component reactor with %s, publication=%s, monorepo=%s',
      (dependencies, publish, monorepo, expectedCalls) => {
        const reactorWorkflow = parseYaml(
          ejs.render(
            fs.readFileSync(
              path.resolve('src/gh-maven-build/templates/build-release.yaml'),
              'utf8',
            ),
            {
              ...templateData,
              type: 'library',
              isMonoRepo: monorepo,
              componentPomPath: 'module/pom.xml',
              reactorPattern: true,
              reactorPomPath: 'pom.xml',
              reactorDependencies: dependencies,
              artifactRepositoryType: 'GitHubPackages',
              mavenBuildCommand: '--batch-mode clean deploy',
            },
          ),
        );
        const reactorBuild = reactorWorkflow.jobs['build-publish'].steps.find(
          (step) => step.name === 'Publish library artifact',
        );
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'reactor-'));
        try {
          fs.writeFileSync(
            path.join(directory, 'env.sh'),
            'export MAVEN_ARGS="--file wrong"\n',
          );
          fs.writeFileSync(
            path.join(directory, 'mvnw'),
            `#!/bin/bash
case "$*" in
  *project.groupId*) echo example ;;
  *project.artifactId*) echo actual-artifact ;;
  *help:effective-pom*) for arg in "$@"; do case "$arg" in -Doutput=*) output="\${arg#-Doutput=}" ;; esac; done
    printf '<project xmlns="http://maven.apache.org/POM/4.0.0"><groupId>example</groupId><artifactId>actual-artifact</artifactId><version>1.0</version></project>' > "$output" ;;
  *) printf '%s\\t' "$@" >> "$ARGS_FILE"; printf '\\n' >> "$ARGS_FILE" ;;
esac
`,
            { mode: 0o755 },
          );
          const argsFile = path.join(directory, 'calls');
          const result = spawnSync(
            'bash',
            ['-e', '-o', 'pipefail', '-c', reactorBuild.run],
            {
              cwd: directory,
              env: {
                ...process.env,
                RUNNER_TEMP: directory,
                MAVEN_HANDOFF: monorepo ? 'true' : 'false',
                PUBLISH_MAVEN: publish,
                COMPONENT_POM: 'module/pom.xml',
                REACTOR_POM: 'pom.xml',
                MAVEN_REACTOR_CATALOG_POMS: '[]',
                GITHUB_REPOSITORY: 'bcgov/example',
                ARGS_FILE: argsFile,
              },
              encoding: 'utf8',
            },
          );
          expect(result.stderr).toBe('');
          expect(result.status).toBe(0);
          const calls = fs
            .readFileSync(argsFile, 'utf8')
            .trim()
            .split('\n')
            .map((line) => line.split('\t'));
          expect(calls).toHaveLength(expectedCalls.length);
          calls.forEach((args, index) => {
            expect(args).toContain('example:actual-artifact');
            expect(args).toContain('pom.xml');
            expect(args).toEqual(expect.arrayContaining(expectedCalls[index]));
            expect(args.includes('--also-make')).toBe(
              dependencies === 'also-make',
            );
          });
        } finally {
          fs.rmSync(directory, { recursive: true, force: true });
        }
      },
    );

    it.each([
      ['true', 'false', 'install'],
      ['true', 'true', 'deploy'],
      ['false', 'false', 'deploy'],
    ])(
      'runs one lifecycle for handoff=%s and publish=%s',
      (handoff, publish, goal) => {
        const directory = fs.mkdtempSync(
          path.join(os.tmpdir(), 'maven-handoff-'),
        );
        try {
          fs.writeFileSync(
            path.join(directory, 'env.sh'),
            'export MAVEN_ARGS="--file component/"\n',
          );
          fs.writeFileSync(
            path.join(directory, 'mvnw'),
            '#!/bin/sh\nprintf "%s\\n" "$@" > "$ARGS_FILE"\nprintf "%s" "${MAVEN_ARGS-unset}" > "$MAVEN_ARGS_FILE"\n',
            { mode: 0o755 },
          );
          const argsFile = path.join(directory, 'args');
          const result = spawnSync(
            'bash',
            ['-e', '-o', 'pipefail', '-c', build.run],
            {
              cwd: directory,
              env: {
                ...process.env,
                MAVEN_HANDOFF: handoff,
                RUNNER_TEMP: directory,
                PUBLISH_MAVEN: publish,
                COMPONENT_POM: 'libraries/model/pom.xml',
                MAVEN_REACTOR_POMS: '[]',
                MAVEN_REACTOR_BUILD_ONLY_POMS: '[]',
                MAVEN_PUBLISH_REACTOR_OWNER: 'true',
                GITHUB_REPOSITORY: 'bcgov/example',
                ARGS_FILE: argsFile,
                MAVEN_ARGS_FILE: path.join(directory, 'maven-args'),
              },
              encoding: 'utf8',
            },
          );
          expect(result.status).toBe(0);
          const args = fs.readFileSync(argsFile, 'utf8').trim().split('\n');
          expect(
            args.filter((arg) => arg === 'install' || arg === 'deploy'),
          ).toEqual([goal]);
          if (handoff === 'true') {
            expect(args).toContain('--non-recursive');
            expect(args).toContain('libraries/model/pom.xml');
          }
          expect(args.includes('-DdeployAtEnd=true')).toBe(
            handoff === 'true' && publish === 'true',
          );
          expect(
            fs.readFileSync(path.join(directory, 'maven-args'), 'utf8'),
          ).toBe(handoff === 'true' ? 'unset' : '--file component/');
        } finally {
          fs.rmSync(directory, { recursive: true, force: true });
        }
      },
    );

    it.each([
      '--batch-mode -fother/pom.xml deploy',
      '--batch-mode -plother deploy',
      '--batch-mode -rfother deploy',
      '--batch-mode deploy:deploy deploy',
      '--batch-mode org.apache.maven.plugins:maven-deploy-plugin:deploy deploy',
    ])('rejects unsafe handoff command %s', (command) => {
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'maven-handoff-'),
      );
      try {
        fs.writeFileSync(path.join(directory, 'env.sh'), '');
        const script = build.run.replace(
          'maven_args=(--batch-mode clean deploy)',
          `maven_args=(${command})`,
        );
        const result = spawnSync(
          'bash',
          ['-e', '-o', 'pipefail', '-c', script],
          {
            cwd: directory,
            env: {
              ...process.env,
              MAVEN_HANDOFF: 'true',
              PUBLISH_MAVEN: 'false',
            },
            encoding: 'utf8',
          },
        );
        expect(result.status).not.toBe(0);
        expect(result.stdout).toContain('::error::Maven handoff');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it('uses the component POM for metadata in handoff mode', () => {
      const metadata = steps.find(
        (step) => step.name === 'Set build output parameters',
      );
      expect(metadata.env.COMPONENT_POM).toBe('libraries/model/pom.xml');
      expect(metadata.run).toContain('--file "$COMPONENT_POM"');
      expect(workflow.on.workflow_call.inputs.maven_handoff.default).toBe(
        false,
      );
    });

    it('stages only the component coordinates from the isolated repository', () => {
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'maven-handoff-'),
      );
      try {
        const source = path.join(
          directory,
          'maven-repository/example/handoff/model/1.0-SNAPSHOT',
        );
        fs.mkdirSync(source, { recursive: true });
        fs.writeFileSync(path.join(source, 'model-1.0-SNAPSHOT.pom'), 'model');
        fs.writeFileSync(
          path.join(directory, 'mvnw'),
          `#!/bin/sh
  case "$*" in
    *project.groupId*) echo example.handoff ;;
    *project.artifactId*) echo model ;;
    *project.version*) echo 1.0-SNAPSHOT ;;
    *) exit 1 ;;
  esac
  `,
          { mode: 0o755 },
        );
        const stage = steps.find(
          (step) => step.name === 'Stage Maven artifact for this run',
        );
        const result = spawnSync(
          'bash',
          ['-e', '-o', 'pipefail', '-c', stage.run],
          {
            cwd: directory,
            env: {
              ...process.env,
              RUNNER_TEMP: directory,
              COMPONENT_POM: 'model/pom.xml',
              MAVEN_REACTOR_POMS: '[]',
            },
            encoding: 'utf8',
          },
        );
        expect(result.status).toBe(0);
        expect(
          fs.readFileSync(
            path.join(
              directory,
              'maven-artifacts/example/handoff/model/1.0-SNAPSHOT/model-1.0-SNAPSHOT.pom',
            ),
            'utf8',
          ),
        ).toBe('model');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it('restores run artifacts and rejects conflicting coordinates', () => {
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'maven-handoff-'),
      );
      try {
        const fixture = path.join(directory, 'fixtures');
        for (const [name, content] of [
          ['maven-first', 'first'],
          ['maven-second', 'second'],
        ]) {
          const artifact = path.join(fixture, name, 'example/model');
          fs.mkdirSync(artifact, { recursive: true });
          fs.writeFileSync(path.join(artifact, 'model.jar'), content);
        }
        const restore = steps.find(
          (step) => step.name === 'Restore Maven dependencies from this run',
        );
        const run = (names: string[]) =>
          spawnSync(
            'bash',
            [
              '-e',
              '-o',
              'pipefail',
              '-c',
              `gh() { cp -R "$FIXTURE/$5/." "$7"; }\n${restore.run}`,
            ],
            {
              env: {
                ...process.env,
                RUNNER_TEMP: directory,
                GITHUB_ENV: path.join(directory, 'github-env'),
                GITHUB_RUN_ID: '123',
                MAVEN_DEPENDENCIES: JSON.stringify(names),
                FIXTURE: fixture,
              },
              encoding: 'utf8',
            },
          );
        expect(run(['first']).status).toBe(0);
        const conflicting = run(['second']);
        expect(conflicting.status).not.toBe(0);
        expect(conflicting.stdout).toContain('Conflicting Maven dependency');
        expect(
          fs.readFileSync(
            path.join(directory, 'maven-repository/example/model/model.jar'),
            'utf8',
          ),
        ).toBe('first');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it.each([
      ['true', '1.15.0-SNAPSHOT'],
      ['false', '1.15.0-42-SNAPSHOT'],
    ])(
      'uses the expected snapshot version when enabled=%s',
      (enabled, expected) => {
        const action = parseYaml(
          ejs.render(
            fs.readFileSync(
              path.resolve('src/util/gh-workflow-template/version-detect.yaml'),
              'utf8',
            ),
            { gitHubProjectSlug: 'bcgov/example' },
          ),
        );
        const setVersion = action.runs.steps.find(
          (step) => step.name === 'Set version',
        );
        const script = setVersion.run
          .replace("${{ startsWith(github.ref, 'refs/tags/v') }}", 'false')
          .replace('${{ github.ref_name }}', 'branch')
          .replace(
            '${{ steps.lookup-pr-merge-ref.outputs.version_modifier }}',
            '42',
          );
        const directory = fs.mkdtempSync(
          path.join(os.tmpdir(), 'maven-version-'),
        );
        try {
          const output = path.join(directory, 'output');
          const result = spawnSync('bash', ['-e', '-c', script], {
            env: {
              ...process.env,
              GITHUB_OUTPUT: output,
              DEFAULT_VERSION: '1.15.0-SNAPSHOT',
              MANUAL_SNAPSHOT: 'false',
              STANDARD_SNAPSHOT: enabled,
            },
            encoding: 'utf8',
          });
          expect(result.status).toBe(0);
          expect(fs.readFileSync(output, 'utf8').trim()).toBe(
            `version=${expected}`,
          );
        } finally {
          fs.rmSync(directory, { recursive: true, force: true });
        }
      },
    );
  });

  it.each([
    ['valid', 'test-token', '200', 0, 0],
    ['empty', '', '200', 0, 1],
    ['unauthorized', 'test-token', '401', 22, 1],
    ['revoked', 'test-token', '403', 22, 1],
    ['server error', 'test-token', '500', 22, 1],
    ['redirect', 'test-token', '302', 0, 1],
    ['timeout', 'test-token', '000', 28, 1],
    ['connection error', 'test-token', '000', 7, 1],
  ])(
    'handles %s tokens/responses',
    (_, token, httpCode, curlExit, expected) => {
      const result = spawnSync(
        'bash',
        [
          '-e',
          '-o',
          'pipefail',
          '-c',
          `curl() { printf '%s' "$MOCK_HTTP_CODE"; return "$MOCK_CURL_EXIT"; }\n${validation.run}`,
        ],
        {
          env: {
            ...process.env,
            BROKER_JWT: token,
            BROKER_URL: 'https://broker.example.invalid',
            MOCK_HTTP_CODE: httpCode,
            MOCK_CURL_EXIT: String(curlExit),
          },
          encoding: 'utf8',
        },
      );
      expect(result.status).toBe(expected);
      expect(result.stdout + result.stderr).not.toContain('test-token');
      if (expected !== 0) {
        expect(result.stdout).toContain('Error:');
      }
      if (!token) {
        expect(result.stdout).toContain(
          '::warning::Broker secret broker_jwt_demo is missing, empty, or unavailable to this workflow run',
        );
        expect(result.stdout).toContain(
          'If this is the wrong secret, change the Client ID',
        );
      }
    },
  );
});
