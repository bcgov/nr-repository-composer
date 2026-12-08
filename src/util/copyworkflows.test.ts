import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import {
  copyCommonBuildWorkflows,
  copyCommonDeploymentConfigWorkflow,
  updateReadmeWithPipelineGuide,
} from './copyworkflows.js';
import type { BaseGenerator } from './base-generator.js';

const mavenTemplates = path.resolve('src/gh-maven-build/templates');

describe('copyCommonDeploymentConfigWorkflow', () => {
  let repoDir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copyworkflows-'));
    fs.mkdirSync(path.join(repoDir, '.git'), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, '.git', 'config'),
      '[core]\n\trepositoryformatversion = 0\n',
    );
    fs.writeFileSync(
      path.join(repoDir, 'catalog-info.yaml'),
      [
        'apiVersion: backstage.io/v1alpha1',
        'kind: Component',
        'metadata:',
        '  name: my-service',
        '  annotations:',
        '    playbook.io.nrs.gov.bc.ca/deploymentConfigPaths: playbooks',
        '',
      ].join('\n'),
    );
    process.chdir(repoDir);
  });

  describe('OCI cleanup workflow generation', () => {
    let directory: string;
    let previousCwd: string;

    beforeEach(() => {
      previousCwd = process.cwd();
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'oci-cleanup-'));
      fs.mkdirSync(path.join(directory, '.git'));
      fs.writeFileSync(path.join(directory, '.git/config'), '[core]\n');
      process.chdir(directory);
    });

    afterEach(() => {
      process.chdir(previousCwd);
      fs.rmSync(directory, { recursive: true, force: true });
    });

    function run(rootType: string) {
      fs.mkdirSync('library');
      fs.writeFileSync(
        'catalog-info.yaml',
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Component',
          metadata: { name: 'root' },
          spec: { type: rootType },
        }) +
          '---\n' +
          stringify({
            apiVersion: 'backstage.io/v1alpha1',
            kind: 'Location',
            metadata: { name: 'location' },
            spec: { targets: ['./library/catalog-info.yaml'] },
          }),
      );
      fs.writeFileSync(
        'library/catalog-info.yaml',
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Component',
          metadata: { name: 'library' },
          spec: { type: 'library' },
        }),
      );
      const copyTpl = jest.fn();
      const generator = {
        templatePath: (target: string) => target,
        fs: { copyTpl, exists: () => false },
      } as unknown as BaseGenerator;
      copyCommonBuildWorkflows(generator, {
        serviceName: 'library',
        type: 'library',
        gitHubProjectSlug: 'example/repo',
      });
      return copyTpl.mock.calls.filter(
        ([source]) =>
          source.endsWith('/delete-pr-image.yaml') ||
          source.endsWith('/delete-pre-packages.yaml'),
      );
    }

    it('excludes library components from OCI package cleanup', () => {
      const calls = run('service');
      expect(calls).toHaveLength(2);
      for (const call of calls) expect(call[2].services).toEqual(['root']);
    });

    it('does not generate empty cleanup matrices for library-only repositories', () => {
      expect(run('library')).toHaveLength(0);
    });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('includes paths migrated into the composer answers in the deployment workflow', () => {
    const copyTpl = jest.fn();
    const generator = {
      fs: { copyTpl },
      templatePath: (template: string) => template,
      writingBackstage: () => true,
    };

    copyCommonDeploymentConfigWorkflow('', generator, {});

    const buildDcWorkflow = copyTpl.mock.calls.find(([_, destination]) =>
      destination.endsWith('.github/workflows/build-dc.yaml'),
    );
    expect(buildDcWorkflow?.[2].deploymentConfigPaths).toContain('playbooks');
  });

  it('excludes libraries and preserves deployment project and runner overrides', () => {
    fs.mkdirSync('library');
    fs.writeFileSync(
      'catalog-info.yaml',
      stringify({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: { name: 'api' },
        spec: { type: 'service', system: 'example' },
      }) +
        '---\n' +
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Location',
          metadata: { name: 'location' },
          spec: { targets: ['./library/catalog-info.yaml'] },
        }),
    );
    fs.writeFileSync(
      'catalog-composer.yaml',
      stringify({
        apiVersion: 'composer.io.nrs.gov.bc.ca/v1',
        kind: 'NRComposer',
        spec: {
          answers: {
            deploymentProjectName: 'EXAMPLE',
            deploymentConfigPaths: 'playbooks',
          },
        },
      }),
    );
    fs.writeFileSync(
      'library/catalog-info.yaml',
      stringify({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: { name: 'library' },
        spec: { type: 'library', system: 'example' },
      }),
    );
    const copyTpl = jest.fn();
    const generator = {
      fs: { copyTpl },
      templatePath: (template: string) => template,
      writingBackstage: () => true,
    };

    copyCommonDeploymentConfigWorkflow('', generator, {
      projectName: 'example',
      customRunner: 'custom-runner',
      deploymentConfigRunner: 'ubuntu-latest',
    });

    const buildDc = copyTpl.mock.calls.find(([_, destination]) =>
      destination.endsWith('.github/workflows/build-dc.yaml'),
    );
    expect(buildDc?.[2].customRunner).toBe('ubuntu-latest');
    expect(buildDc?.[2].services).toEqual([
      {
        index: 0,
        projectName: 'EXAMPLE',
        serviceName: 'api',
        tokenEnvVar: 'ACTION_TOKEN_DCBUILD_0',
      },
    ]);
  });

  it('generates monorepo guidance without treating library members as services', () => {
    fs.mkdirSync('library');
    fs.writeFileSync(
      'catalog-info.yaml',
      stringify({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: { name: 'api' },
        spec: { type: 'service' },
      }) +
        '---\n' +
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Location',
          metadata: { name: 'location' },
          spec: { targets: ['./library/catalog-info.yaml'] },
        }),
    );
    fs.writeFileSync(
      'catalog-composer.yaml',
      stringify({
        apiVersion: 'composer.io.nrs.gov.bc.ca/v1',
        kind: 'NRComposer',
        spec: { generators: ['gh-maven-build'] },
      }),
    );
    fs.writeFileSync(
      'library/catalog-info.yaml',
      stringify({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Component',
        metadata: { name: 'library' },
        spec: { type: 'library' },
      }),
    );
    fs.writeFileSync('README.md', 'Project-specific documentation.\n');
    const generator = {
      _getGeneratorName: () => 'gh-maven-build',
      templatePath: (template: string) =>
        path.resolve(mavenTemplates, template),
      fs: {
        write: (file: string, value: string) => fs.writeFileSync(file, value),
      },
    };

    updateReadmeWithPipelineGuide(generator);
    const readme = fs.readFileSync('README.md', 'utf8');
    expect(readme).toContain('Project-specific documentation.');
    expect(readme).toContain('Components in this repository:');
    expect(readme).toContain('[library](library) - library');
    expect(readme).toContain('source env.sh build .');
    expect(readme).not.toContain('source env.sh build ./library');
    expect(readme).toContain('#### Setting the Artifact Version');

    updateReadmeWithPipelineGuide(generator);
    expect(fs.readFileSync('README.md', 'utf8')).toBe(readme);
  });
});
