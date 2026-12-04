import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ejs from 'ejs';
import { parse } from 'yaml';
import MavenBuildGenerator from './index.js';
import { BackstageStorage } from '../util/backstage.storage.js';
import {
  PROMPT_MAVEN_ARTIFACT_MODULE,
  PROMPT_MAVEN_LIBRARY_MODULES,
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
      "${{ github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v') }}",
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

  it('rejects adding a second publishing path to an existing library build', () => {
    const generator = Object.assign(
      Object.create(MavenBuildGenerator.prototype),
      {
        answers: { ...defaults, type: 'library', mavenLibraryModules: 'model' },
      },
    );
    expect(() => generator._postPrompt()).toThrow('library builds already use');
  });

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
      ];
      storage.processAssumeDefaultValue(questions, false);
      expect(storage.getAnswers()).toMatchObject({
        mavenArtifactModule: '',
        mavenLibraryModules: '',
      });
      storage.set('mavenArtifactModule', 'endpoints');
      storage.set('mavenLibraryModules', 'client,common,model');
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
      });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
