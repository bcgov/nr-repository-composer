import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import ejs from 'ejs';
import { parse } from 'yaml';
import MavenBuildGenerator from './index.js';
import { BackstageStorage } from '../util/backstage.storage.js';
import {
  PROMPT_MAVEN_ARTIFACT_MODULE,
  PROMPT_MAVEN_LIBRARY_MODULES,
  PROMPT_MAVEN_MANUAL_SNAPSHOTS,
  PROMPT_MAVEN_PR_SNAPSHOTS,
} from '../util/prompts.js';

jest.mock('yeoman-generator', () => ({
  __esModule: true,
  default: class {},
}));
jest.mock('../util/pd-helpers.js', () => ({
  writeJavaMavenFiles: jest.fn(),
}));

const template = fs.readFileSync(
  path.resolve('src/gh-maven-build/templates/build-release.yaml'),
  'utf8',
);
const defaults = {
  projectName: 'demo',
  serviceName: 'demo',
  type: 'service',
  hasBrokerClientId: false,
  brokerJwt: 'BROKER_JWT',
  license: 'Apache-2.0',
  isMonoRepo: false,
  unitTestsPath: '',
  relativePath: '',
  publishRelativePath: 'dist',
  publishArtifactSuffix: '.',
  publishDirectory: 'dist',
  pomRoot: './',
  mavenArtifactModule: '',
  mavenLibraryModules: [],
  mavenPublishManualSnapshots: false,
  mavenPublishPrSnapshots: false,
  javaVersion: '21',
  mavenBuildCommand: '--batch-mode clean package',
  ociArtifacts: [],
  customRunner: 'ubuntu-latest',
  toolsBuildSecrets: '',
};

function render(overrides = {}) {
  return parse(ejs.render(template, { ...defaults, ...overrides }));
}

describe('opt-in Maven publishing', () => {
  it.each(['service', 'website', 'library'])(
    'preserves existing Maven credentials for %s without module selection',
    (type) => {
      const steps = render({ type }).jobs['build-publish'].steps;
      const metadata = steps.find(
        (step) => step.name === 'Set build output parameters',
      );
      const build = steps.find((step) => step.name === 'Build artifact');
      const legacyLibrary = steps.find(
        (step) => step.name === 'Publish library artifact',
      );
      expect(metadata.env).toEqual({
        VERSION: '${{ steps.version-detect.outputs.version }}',
      });
      expect(build.env.GITHUB_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
      expect(build.env.GITHUB_USERNAME).toBeUndefined();
      expect(legacyLibrary.env.GITHUB_TOKEN).toBe(
        '${{ secrets.GITHUB_TOKEN }}',
      );
      expect(legacyLibrary.env.GITHUB_USERNAME).toBeUndefined();
    },
  );

  it.each([
    { mavenArtifactModule: 'endpoints' },
    { mavenLibraryModules: ['client'] },
    { type: 'library', mavenPublishManualSnapshots: true },
  ])('supplies Maven credentials for selected modules: %o', (options) => {
    const steps = render(options).jobs['build-publish'].steps;
    for (const name of ['Set build output parameters', 'Build artifact']) {
      const env = steps.find((step) => step.name === name).env;
      expect(env.GITHUB_USERNAME).toBe('${{ github.actor }}');
      expect(env.GITHUB_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
    }
    const publish = steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    if (publish) {
      expect(publish.env.GITHUB_USERNAME).toBe('${{ github.actor }}');
      expect(publish.env.GITHUB_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
    }
  });

  it.each(['service', 'library'])(
    'leaves existing %s publishing unchanged when disabled',
    (type) => {
      const steps = render({ type }).jobs['build-publish'].steps;
      expect(
        steps.find((step) => step.name === 'Publish Maven libraries'),
      ).toBeUndefined();
      expect(
        steps.find((step) => step.name === 'Publish library artifact').if,
      ).toBe(`\${{ '${type}' == 'library' }}`);
      expect(steps.find((step) => step.name === 'Publish artifact').if).toBe(
        `\${{ '${type}' != 'library' }}`,
      );
      expect(
        steps.find((step) => step.name === 'Set build output parameters').run,
      ).toContain('$(./mvnw help:evaluate');
    },
  );

  it('publishes the selected reactor and parent only on tag pushes, while retaining OCI publishing', () => {
    const workflow = render({
      mavenArtifactModule: 'endpoints',
      mavenLibraryModules: ['rest-client', 'rest-common', 'model'],
      toolsBuildSecrets: 'ARTIFACTORY_USERNAME,ARTIFACTORY_PASSWORD',
    });
    const steps = workflow.jobs['build-publish'].steps;
    const publish = steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    expect(publish.if).toBe(
      "${{ (github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')) }}",
    );
    expect(publish.run).toContain(
      "--projects '.,rest-client,rest-common,model'",
    );
    expect(publish.run).not.toContain('--also-make');
    expect(publish.run).toContain('maven-deploy-plugin:3.1.4:deploy');
    expect(publish.env.VERSION).toBe(
      '${{ steps.version-detect.outputs.version }}',
    );
    expect(publish.env.GITHUB_USERNAME).toBe('${{ github.actor }}');
    expect(publish.env.ARTIFACTORY_PASSWORD).toBe(
      '${{ secrets.ARTIFACTORY_PASSWORD }}',
    );
    expect(steps.find((step) => step.name === 'Build artifact').run).toContain(
      'ARTIFACT_ROOT="./endpoints/"',
    );
    expect(
      steps.find((step) => step.name === 'Set build output parameters').run,
    ).toContain('--projects "endpoints" help:evaluate');
    expect(steps.find((step) => step.name === 'Publish artifact').uses).toBe(
      './.github/actions/oci-publish',
    );
    expect(workflow.on.push.tags).toEqual(['v*']);
    expect(workflow.on.pull_request).toBeDefined();
  });

  it('runs from the git root for a nested component and uses the same version for every selected project', () => {
    const step = render({
      relativePath: 'backend',
      mavenLibraryModules: ['client', 'common', 'model'],
    }).jobs['build-publish'].steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-publish-'));
    try {
      fs.writeFileSync(
        path.join(directory, 'env.sh'),
        'test "$2" = "./backend"\n',
      );
      fs.writeFileSync(
        path.join(directory, 'mvnw'),
        '#!/bin/sh\nprintf "%s\\n" "$@"\n',
        { mode: 0o755 },
      );
      const result = spawnSync('bash', ['-e', '-c', step.run], {
        cwd: directory,
        env: {
          ...process.env,
          VERSION: '1.15.0',
          GITHUB_REPOSITORY: 'bcgov/demo',
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(result.stdout.split('\n')).toEqual(
        expect.arrayContaining([
          '-Drevision=1.15.0',
          './backend/pom.xml',
          '.,client,common,model',
          '-DaltDeploymentRepository=github::https://maven.pkg.github.com/bcgov/demo',
          '-DdeployAtEnd=true',
        ]),
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ['', './', './pom.xml'],
    ['backend', './', './backend/pom.xml'],
    ['backend', './reactor/', './backend/reactor/pom.xml'],
    ['backend', 'reactor', './backend/reactor/pom.xml'],
  ])(
    'uses the normalized POM path for component %s and POM root %s',
    (relativePath, pomRoot, expectedPath) => {
      const options = {
        relativePath,
        pomRoot,
        mavenArtifactModule: 'endpoints',
        mavenLibraryModules: ['client'],
      };
      const steps = render(options).jobs['build-publish'].steps;
      expect(
        steps.find((step) => step.name === 'Set build output parameters').run,
      ).toContain(`--file "${expectedPath}"`);
      expect(
        steps.find((step) => step.name === 'Publish Maven libraries').run,
      ).toContain(`--file '${expectedPath}'`);
      const librarySteps = render({ ...options, type: 'library' }).jobs[
        'build-publish'
      ].steps;
      expect(
        librarySteps.find((step) => step.name === 'Build library reactor').run,
      ).toContain(`--file '${expectedPath}'`);
    },
  );

  it.each([
    '../model',
    'a/../../b',
    'client;echo bad',
    'client,,model',
    'model,model',
    null,
    ['model'],
  ])(
    'rejects unsafe or ambiguous module selection %s, including stored answers',
    (mavenLibraryModules) => {
      expect(
        PROMPT_MAVEN_LIBRARY_MODULES.validate(mavenLibraryModules),
      ).not.toBe(true);
      const generator = Object.assign(
        Object.create(MavenBuildGenerator.prototype),
        {
          answers: { ...defaults, mavenLibraryModules },
        },
      );
      expect(() => generator._postPrompt()).toThrow('mavenLibraryModules:');
    },
  );

  it('does not mask failed application-module metadata evaluation', () => {
    const step = render({ mavenArtifactModule: 'endpoints' }).jobs[
      'build-publish'
    ].steps.find((step) => step.name === 'Set build output parameters');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-metadata-'));
    try {
      fs.writeFileSync(path.join(directory, 'env.sh'), '');
      fs.writeFileSync(path.join(directory, 'mvnw'), '#!/bin/sh\nexit 42\n', {
        mode: 0o755,
      });
      const output = path.join(directory, 'output');
      const result = spawnSync('bash', ['-e', '-c', step.run], {
        cwd: directory,
        env: { ...process.env, VERSION: '1.15.0', GITHUB_OUTPUT: output },
        encoding: 'utf8',
      });
      expect(result.status).toBe(42);
      expect(fs.readFileSync(output, 'utf8')).not.toContain('artifact_id=');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(['mavenPublishManualSnapshots', 'mavenPublishPrSnapshots'])(
    'requires selected modules for application snapshots with %s',
    (option) => {
      const generator = Object.assign(
        Object.create(MavenBuildGenerator.prototype),
        {
          answers: {
            ...defaults,
            mavenLibraryModules: '',
            [option]: true,
          },
        },
      );
      expect(() => generator._postPrompt()).toThrow(
        'requires mavenLibraryModules',
      );
    },
  );

  it('rejects non-boolean stored snapshot options', () => {
    const generator = Object.assign(
      Object.create(MavenBuildGenerator.prototype),
      {
        answers: {
          ...defaults,
          mavenLibraryModules: 'model',
          mavenPublishManualSnapshots: 'false',
        },
      },
    );
    expect(() => generator._postPrompt()).toThrow(
      'mavenPublishManualSnapshots: Use true or false',
    );
  });

  it('publishes selected library modules from the configured POM root without the legacy deploy', () => {
    const workflow = render({
      type: 'library',
      relativePath: 'libraries/core',
      pomRoot: 'reactor',
      mavenLibraryModules: ['api', 'model'],
      mavenPublishManualSnapshots: true,
    });
    const steps = workflow.jobs['build-publish'].steps;
    const build = steps.find((step) => step.name === 'Build library reactor');
    const publish = steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    expect(build.run).toContain("--file './libraries/core/reactor/pom.xml'");
    expect(build.run).toContain("--projects '.,api,model'");
    expect(publish.run).toContain("--file './libraries/core/reactor/pom.xml'");
    expect(publish.run).toContain("--projects '.,api,model'");
    expect(publish.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(publish.if).toContain("startsWith(github.ref, 'refs/heads/')");
    expect(
      steps.find((step) => step.name === 'Publish library artifact'),
    ).toBeUndefined();
    expect(
      steps.find((step) => step.id === 'version-detect').with.MANUAL_SNAPSHOT,
    ).toBe('true');
  });

  it('publishes only the root for a standalone library with manual snapshots', () => {
    const steps = render({
      type: 'library',
      mavenPublishManualSnapshots: true,
    }).jobs['build-publish'].steps;
    expect(
      steps.find((step) => step.name === 'Build library reactor').run,
    ).toContain("--projects '.'");
    expect(
      steps.find((step) => step.name === 'Publish Maven libraries').run,
    ).toContain("--projects '.'");
  });

  it('keeps existing library deploy commands when the new options are disabled', () => {
    const workflow = render({
      type: 'library',
      mavenBuildCommand: '--batch-mode clean deploy',
    });
    const steps = workflow.jobs['build-publish'].steps;
    expect(
      steps.find((step) => step.name === 'Publish library artifact').run,
    ).toContain('--batch-mode clean deploy');
    expect(
      steps.find((step) => step.name === 'Publish Maven libraries'),
    ).toBeUndefined();
    expect(
      steps.find((step) => step.id === 'version-detect').with.MANUAL_SNAPSHOT,
    ).toBeUndefined();
  });

  it('uses the same manual snapshot version for an application and its selected libraries', () => {
    const workflow = render({
      mavenArtifactModule: 'endpoints',
      mavenLibraryModules: ['client'],
      mavenPublishManualSnapshots: true,
    });
    const steps = workflow.jobs['build-publish'].steps;
    expect(
      steps.find((step) => step.id === 'version-detect').with.MANUAL_SNAPSHOT,
    ).toBe('true');
    expect(
      steps.find((step) => step.name === 'Publish Maven libraries').if,
    ).toContain("github.event_name == 'workflow_dispatch'");
    expect(
      steps.find((step) => step.name === 'Build artifact').env.VERSION,
    ).toBe(
      steps.find((step) => step.name === 'Publish Maven libraries').env.VERSION,
    );
  });

  it.each([
    [
      'pull_request',
      'synchronize',
      'main',
      'bcgov/demo',
      'refs/pull/42/merge',
      true,
    ],
    [
      'pull_request',
      'synchronize',
      'main',
      'other/demo',
      'refs/pull/42/merge',
      false,
    ],
    [
      'pull_request',
      'synchronize',
      'develop',
      'bcgov/demo',
      'refs/pull/42/merge',
      false,
    ],
    [
      'pull_request',
      'opened',
      'main',
      'bcgov/demo',
      'refs/pull/42/merge',
      false,
    ],
    [
      'pull_request',
      'reopened',
      'main',
      'bcgov/demo',
      'refs/pull/42/merge',
      false,
    ],
    ['push', '', '', '', 'refs/heads/main', false],
    ['push', '', '', '', 'refs/tags/v1.15.0', true],
    ['workflow_dispatch', '', '', '', 'refs/heads/feature', true],
    ['workflow_dispatch', '', '', '', 'refs/tags/v1.15.0', false],
  ])(
    'gates publication for %s %s targeting %s from %s at %s',
    (eventName, action, baseRef, headRepo, ref, expected) => {
      const step = render({
        mavenLibraryModules: ['client'],
        mavenPublishManualSnapshots: true,
        mavenPublishPrSnapshots: true,
      }).jobs['build-publish'].steps.find(
        (item) => item.name === 'Publish Maven libraries',
      );
      const github = {
        event_name: eventName,
        ref,
        repository: 'bcgov/demo',
        event: {
          action,
          pull_request: {
            base: { ref: baseRef },
            head: { repo: { full_name: headRepo } },
          },
        },
      };
      expect(
        runInNewContext(step.if.slice(3, -2), {
          github,
          startsWith: (value: string, prefix: string) =>
            value.startsWith(prefix),
        }),
      ).toBe(expected);
    },
  );

  it('enables PR snapshots independently from manual snapshots', () => {
    const steps = render({
      type: 'library',
      mavenPublishPrSnapshots: true,
    }).jobs['build-publish'].steps;
    const version = steps.find((step) => step.id === 'version-detect');
    const publish = steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    expect(version.with.STANDARD_SNAPSHOT).toBe('true');
    expect(version.with.MANUAL_SNAPSHOT).toBeUndefined();
    expect(publish.if).toContain("github.event.action == 'synchronize'");
    expect(publish.if).not.toContain('workflow_dispatch');
    expect(publish.run).toContain("--projects '.'");
  });

  it('does not publish PR snapshots when only manual snapshots are enabled', () => {
    const publish = render({
      mavenLibraryModules: ['client'],
      mavenPublishManualSnapshots: true,
    }).jobs['build-publish'].steps.find(
      (step) => step.name === 'Publish Maven libraries',
    );
    expect(publish.if).not.toContain('pull_request');
  });

  it('checks out a manual branch without requiring a pull request', () => {
    const actionTemplate = fs.readFileSync(
      path.resolve('src/util/gh-workflow-template/version-detect.yaml'),
      'utf8',
    );
    const action = parse(
      ejs.render(actionTemplate, { gitHubProjectSlug: 'bcgov/demo' }),
    );
    const lookup = action.runs.steps.find(
      (step) => step.id === 'lookup-pr-merge-ref',
    );
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'maven-manual-version-'),
    );
    try {
      const output = path.join(directory, 'output');
      const script = lookup.run
        .replaceAll('${{ github.ref_type }}', 'branch')
        .replaceAll("${{ github.ref_name != 'main' }}", 'true')
        .replaceAll('${{ github.ref_name }}', 'feature/test')
        .replaceAll('${{ github.head_ref || github.ref_name }}', 'feature/test')
        .replaceAll('${{ inputs.GITHUB_TOKEN }}', 'unused');
      const result = spawnSync('bash', ['-e', '-c', script], {
        env: {
          ...process.env,
          MANUAL_SNAPSHOT: 'true',
          EVENT_NAME: 'workflow_dispatch',
          REF_TYPE: 'branch',
          GITHUB_REF: 'refs/heads/feature/test',
          GITHUB_OUTPUT: output,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(fs.readFileSync(output, 'utf8')).toContain(
        'checkout_ref=refs/heads/feature/test',
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ['true', 'false', 'false', 'feature/test', '', '1.15.0-SNAPSHOT'],
    ['true', 'false', 'false', 'main', 'main', '1.15.0-SNAPSHOT'],
    ['true', 'false', 'false', '42/merge', '42', '1.15.0-SNAPSHOT'],
    ['true', 'false', 'true', 'v1.16.0', 'v1.16.0', '1.16.0'],
    ['false', 'true', 'false', '42/merge', '42', '1.15.0-SNAPSHOT'],
    ['false', 'true', 'true', 'v1.16.0', 'v1.16.0', '1.16.0'],
    ['false', 'false', 'false', '42/merge', '42', '1.15.0-42-SNAPSHOT'],
    ['false', 'false', 'true', 'v1.16.0', 'v1.16.0', '1.16.0'],
  ])(
    'detects version with manual=%s, standard=%s, release=%s, ref=%s',
    (
      manualSnapshot,
      standardSnapshot,
      isRelease,
      refName,
      modifier,
      expectedVersion,
    ) => {
      const actionTemplate = fs.readFileSync(
        path.resolve('src/util/gh-workflow-template/version-detect.yaml'),
        'utf8',
      );
      const action = parse(
        ejs.render(actionTemplate, { gitHubProjectSlug: 'bcgov/demo' }),
      );
      const setVersion = action.runs.steps.find(
        (step) => step.id === 'set-version',
      );
      expect(setVersion.env.MANUAL_SNAPSHOT).toBe(
        '${{ inputs.MANUAL_SNAPSHOT }}',
      );
      expect(setVersion.env.STANDARD_SNAPSHOT).toBe(
        '${{ inputs.STANDARD_SNAPSHOT }}',
      );
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'maven-version-'),
      );
      try {
        const output = path.join(directory, 'output');
        const versionScript = setVersion.run
          .replaceAll("${{ startsWith(github.ref, 'refs/tags/v') }}", isRelease)
          .replaceAll('${{ github.ref_name }}', refName)
          .replaceAll(
            '${{ steps.lookup-pr-merge-ref.outputs.version_modifier }}',
            modifier,
          );
        const result = spawnSync('bash', ['-e', '-c', versionScript], {
          env: {
            ...process.env,
            DEFAULT_VERSION: '1.15.0-SNAPSHOT',
            MANUAL_SNAPSHOT: manualSnapshot,
            STANDARD_SNAPSHOT: standardSnapshot,
            GITHUB_OUTPUT: output,
          },
          encoding: 'utf8',
        });
        expect(result.status).toBe(0);
        expect(fs.readFileSync(output, 'utf8').trim()).toBe(
          `version=${expectedVersion}`,
        );
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('restores optional defaults for old catalogs and round-trips module choices', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-catalog-'));
    try {
      const catalog = path.join(directory, 'catalog-info.yaml');
      fs.writeFileSync(
        catalog,
        'apiVersion: backstage.io/v1alpha1\nkind: Component\nmetadata:\n  name: demo\n',
      );
      const storage = new BackstageStorage(
        'test',
        'Component',
        undefined,
        catalog,
      );
      const questions = [
        PROMPT_MAVEN_ARTIFACT_MODULE,
        PROMPT_MAVEN_LIBRARY_MODULES,
        PROMPT_MAVEN_MANUAL_SNAPSHOTS,
        PROMPT_MAVEN_PR_SNAPSHOTS,
      ];
      storage.processAssumeDefaultValue(questions, false);
      expect(storage.getAnswers()).toMatchObject({
        mavenArtifactModule: '',
        mavenLibraryModules: '',
        mavenPublishManualSnapshots: false,
        mavenPublishPrSnapshots: false,
      });
      storage.set('mavenArtifactModule', 'endpoints');
      storage.set('mavenLibraryModules', 'client,common,model');
      storage.set('mavenPublishManualSnapshots', true);
      storage.set('mavenPublishPrSnapshots', true);
      storage.save();
      expect(
        new BackstageStorage(
          'test',
          'Component',
          undefined,
          catalog,
        ).getAnswers(),
      ).toMatchObject({
        mavenArtifactModule: 'endpoints',
        mavenLibraryModules: 'client,common,model',
        mavenPublishManualSnapshots: true,
        mavenPublishPrSnapshots: true,
      });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
