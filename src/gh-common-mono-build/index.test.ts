import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ejs from 'ejs';
import { parse, stringify } from 'yaml';
import MonoBuildGenerator from './index.js';
import { BackstageStorage } from '../util/backstage.storage.js';
import { BACKSTAGE_KIND_LOCATION } from '../util/yaml.js';

jest.mock('yeoman-generator', () => ({
  __esModule: true,
  default: class {},
}));

describe('monorepo build dependencies', () => {
  let directory: string;
  let previousCwd: string;
  const template = fs.readFileSync(
    path.resolve('src/gh-common-mono-build/templates/build-release.yaml'),
    'utf8',
  );

  beforeEach(() => {
    previousCwd = process.cwd();
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-build-'));
    fs.mkdirSync(path.join(directory, '.git'));
    fs.writeFileSync(path.join(directory, '.git', 'config'), '[core]\n');
    process.chdir(directory);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function generate(
    components: {
      name: string;
      namespace?: string;
      spec?: Record<string, unknown>;
      generators?: string[];
      annotations?: Record<string, string>;
      answers?: Record<string, unknown>;
    }[],
    answers: Record<string, unknown> = {},
    rootComponent?: { name: string; spec: Record<string, unknown> },
  ) {
    const targets = components.map((component, index) => {
      const componentDir = path.join(directory, `component-${index}`);
      fs.mkdirSync(componentDir);
      const target = `component-${index}/catalog-info.yaml`;
      fs.writeFileSync(
        path.join(directory, target),
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Component',
          metadata: {
            name: component.name,
            namespace: component.namespace,
            annotations: component.annotations,
          },
          spec: component.spec ?? {},
        }),
      );
      fs.writeFileSync(path.join(componentDir, 'pom.xml'), '<project/>');
      if (component.generators || component.answers) {
        fs.writeFileSync(
          path.join(componentDir, 'catalog-composer.yaml'),
          stringify({
            apiVersion: 'composer.io.nrs.gov.bc.ca/v1',
            kind: 'NRComposer',
            spec: {
              generators: component.generators,
              answers: component.answers,
            },
          }),
        );
      }
      return target;
    });
    const catalogPath = path.join(directory, 'catalog-info.yaml');
    const location = {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Location',
      metadata: { name: 'root' },
      spec: { targets },
    };
    fs.writeFileSync(
      catalogPath,
      (rootComponent
        ? stringify({
            apiVersion: 'backstage.io/v1alpha1',
            kind: 'Component',
            metadata: { name: rootComponent.name },
            spec: rootComponent.spec,
          }) + '---\n'
        : '') + stringify(location),
    );
    fs.writeFileSync(
      path.join(directory, 'catalog-composer.yaml'),
      stringify({
        apiVersion: 'composer.io.nrs.gov.bc.ca/v1',
        kind: 'NRComposer',
        spec: { answers, generators: rootComponent ? ['gh-maven-build'] : [] },
      }),
    );
    const copyTpl = jest.fn();
    const generator = {
      config: new BackstageStorage(
        'test',
        BACKSTAGE_KIND_LOCATION,
        undefined,
        catalogPath,
      ),
      rootGeneratorName: () => 'test',
      destinationRoot: () => directory,
      destinationPath: (target: string) => path.join(directory, target),
      templatePath: (target: string) => target,
      fs: { copyTpl },
    } as unknown as MonoBuildGenerator;
    MonoBuildGenerator.prototype.writing.call(generator);
    return parse(ejs.render(template, copyTpl.mock.calls[0][2]));
  }

  it('uses local component dependencies in both directions and ignores composition and external entities', () => {
    const workflow = generate([
      {
        name: 'web',
        namespace: 'team',
        spec: {
          dependsOn: [
            'component:library',
            'Component:TEAM/Library',
            'resource:team/library',
            'component:other/library',
            'component:team/external',
          ],
          subcomponentOf: 'component:ignored',
        },
      },
      {
        name: 'library',
        namespace: 'team',
        spec: {
          dependencyOf: ['component:web', 'resource:database'],
          dependsOn: ['component:default/base'],
        },
      },
      { name: 'base' },
      { name: 'ignored', namespace: 'team' },
    ]);

    expect(workflow.jobs.web.needs).toEqual(['library']);
    expect(workflow.jobs.library.needs).toEqual(['base']);
    expect(workflow.jobs.base.needs).toBeUndefined();
    expect(workflow.jobs.ignored.needs).toBeUndefined();
  });

  it('builds the declaring component before its dependencyOf targets', () => {
    const workflow = generate([
      { name: 'library', spec: { dependencyOf: ['component:web'] } },
      { name: 'web' },
    ]);
    expect(workflow.jobs.web.needs).toEqual(['library']);
    expect(workflow.jobs.library.needs).toBeUndefined();
  });

  it.each([
    [{ dependsOn: 'component:library' }, /spec.dependsOn must be an array/],
    [{ dependsOn: ['library'] }, /Invalid .* entity reference/],
    [{ dependencyOf: [42] }, /Invalid .* entity reference/],
  ])('rejects invalid relationship values', (spec, error) => {
    expect(() => generate([{ name: 'web', spec }])).toThrow(error);
  });

  it('rejects circular dependencies', () => {
    expect(() =>
      generate([
        { name: 'web', spec: { dependsOn: ['component:library'] } },
        { name: 'library', spec: { dependsOn: ['component:web'] } },
      ]),
    ).toThrow(/Circular monorepo build dependency/);
  });

  it('rejects duplicate job names across namespaces', () => {
    expect(() =>
      generate([
        { name: 'web', namespace: 'team-a' },
        { name: 'web', namespace: 'team-b' },
      ]),
    ).toThrow(/Duplicate monorepo build job name/);
  });

  it('passes transitive Maven library artifacts to Maven jobs when enabled', () => {
    const maven = ['gh-maven-build'];
    const workflow = generate(
      [
        { name: 'parent', spec: { type: 'library' }, generators: maven },
        {
          name: 'model',
          spec: { type: 'library', dependsOn: ['component:parent'] },
          generators: maven,
        },
        {
          name: 'client',
          spec: { type: 'library', dependsOn: ['component:model'] },
          generators: maven,
        },
        {
          name: 'app',
          spec: { type: 'service', dependsOn: ['component:client'] },
          generators: maven,
        },
        { name: 'other', generators: ['gh-nodejs-build'] },
      ],
      {
        mavenMonorepoHandoff: true,
        mavenPublishManualSnapshots: true,
        mavenPublishPrSnapshots: false,
      },
    );
    expect(workflow.jobs.app.needs).toEqual(['client']);
    expect(JSON.parse(workflow.jobs.app.with.maven_dependencies)).toEqual([
      'parent',
      'model',
      'client',
    ]);
    expect(workflow.jobs.parent.with.maven_dependencies).toBe('[]');
    expect(workflow.jobs.app.with.maven_handoff).toBe(true);
    expect(workflow.jobs.app.with.maven_manual_snapshots).toBe(true);
    expect(workflow.jobs.app.with.maven_pr_snapshots).toBe(false);
    expect(workflow.jobs.other.with).toBeUndefined();
  });

  it('leaves existing Maven monorepo workflows unchanged without opt-in', () => {
    const workflow = generate([
      {
        name: 'library',
        spec: { type: 'library' },
        generators: ['gh-maven-build'],
      },
    ]);
    expect(workflow.jobs.library.with).toBeUndefined();
  });

  it('includes an opted-in root Maven component without a self-referencing Location target', () => {
    const workflow = generate(
      [
        {
          name: 'library',
          spec: { type: 'library' },
          generators: ['gh-maven-build'],
        },
      ],
      { mavenMonorepoHandoff: true },
      {
        name: 'app',
        spec: { type: 'service', dependsOn: ['component:library'] },
      },
    );
    expect(workflow.jobs.app.needs).toEqual(['library']);
    expect(JSON.parse(workflow.jobs.app.with.maven_dependencies)).toEqual([
      'library',
    ]);
  });

  it('keeps related reactor components as separate ordered jobs', () => {
    const workflow = generate(
      [
        {
          name: 'parent',
          spec: { type: 'library' },
          generators: ['gh-maven-build'],
        },
        {
          name: 'model',
          spec: {
            type: 'library',
            subcomponentOf: 'component:parent',
            dependsOn: ['component:parent'],
          },
          generators: ['gh-maven-build'],
        },
      ],
      { mavenMonorepoHandoff: true },
    );
    expect(Object.keys(workflow.jobs)).toEqual(['parent', 'model']);
    expect(workflow.jobs.model.needs).toEqual(['parent']);
    expect(JSON.parse(workflow.jobs.model.with.maven_dependencies)).toEqual([
      'parent',
    ]);
  });

  it('uses configured reactor entrypoints while retaining catalog-only libraries', () => {
    const workflow = generate(
      [
        { name: 'parent', spec: { type: 'library' } },
        {
          name: 'model',
          spec: { type: 'library', dependsOn: ['component:parent'] },
        },
        {
          name: 'common',
          spec: { type: 'library', dependsOn: ['component:model'] },
        },
        {
          name: 'client',
          spec: { type: 'library', dependsOn: ['component:common'] },
          generators: ['gh-maven-build'],
          answers: { reactorPattern: true, reactorDependencies: 'also-make' },
        },
        {
          name: 'app',
          spec: { type: 'service', dependsOn: ['component:common'] },
          generators: ['gh-maven-build'],
        },
      ],
      { mavenMonorepoHandoff: true, configuredBuildsOnly: true },
    );
    expect(Object.keys(workflow.jobs)).toEqual(['client', 'app']);
    expect(workflow.jobs.client.needs).toBeUndefined();
    expect(workflow.jobs.app.needs).toEqual(['client']);
    expect(JSON.parse(workflow.jobs.app.with.maven_dependencies)).toEqual([
      'client',
    ]);
    expect(
      JSON.parse(workflow.jobs.client.with.maven_reactor_catalog_poms),
    ).toEqual([
      'component-2/pom.xml',
      'component-1/pom.xml',
      'component-0/pom.xml',
    ]);
  });

  it('rejects a catalog-only dependency without a reactor job', () => {
    expect(() =>
      generate(
        [
          { name: 'library', spec: { type: 'library' } },
          {
            name: 'app',
            spec: { dependsOn: ['component:library'] },
            generators: ['gh-maven-build'],
          },
        ],
        { mavenMonorepoHandoff: true, configuredBuildsOnly: true },
      ),
    ).toThrow(/no build generator or reactor build/);
  });

  it.each(['../../outside', '../missing'])(
    'rejects a catalog-only reactor POM outside the repository or missing: %s',
    (pomRoot) => {
      expect(() =>
        generate(
          [
            {
              name: 'library',
              spec: { type: 'library' },
              answers: { pomRoot },
            },
            {
              name: 'client',
              spec: { type: 'library', dependsOn: ['component:library'] },
              generators: ['gh-maven-build'],
              answers: {
                reactorPattern: true,
                reactorDependencies: 'also-make',
              },
            },
          ],
          { mavenMonorepoHandoff: true, configuredBuildsOnly: true },
        ),
      ).toThrow(/catalog POM must be a file inside the repository/);
    },
  );

  it('rejects a separate upstream Maven job that could publish twice', () => {
    expect(() =>
      generate(
        [
          {
            name: 'library',
            spec: { type: 'library' },
            generators: ['gh-maven-build'],
          },
          {
            name: 'client',
            spec: { type: 'library', dependsOn: ['component:library'] },
            generators: ['gh-maven-build'],
            answers: { reactorPattern: true, reactorDependencies: 'also-make' },
          },
        ],
        { mavenMonorepoHandoff: true, configuredBuildsOnly: true },
      ),
    ).toThrow(/publish it twice/);
  });

  it.each(['true', 'false'])(
    'rejects legacy reactor publication annotation %s',
    (value) => {
      expect(() =>
        generate(
          [
            {
              name: 'model',
              spec: { type: 'library' },
              generators: ['gh-maven-build'],
              annotations: { 'composer.io.nrs.gov.bc.ca/maven-publish': value },
            },
          ],
          { mavenMonorepoHandoff: true },
        ),
      ).toThrow(/legacy maven-publish reactor grouping/);
    },
  );

  it('rejects invalid handoff configuration', () => {
    expect(() =>
      generate([{ name: 'app' }], { mavenMonorepoHandoff: 'true' }),
    ).toThrow('mavenMonorepoHandoff must be a boolean');
  });
});
