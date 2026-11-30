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
    }[],
  ) {
    const targets = components.map((component, index) => {
      const target = `component-${index}.yaml`;
      fs.writeFileSync(
        path.join(directory, target),
        stringify({
          apiVersion: 'backstage.io/v1alpha1',
          kind: 'Component',
          metadata: { name: component.name, namespace: component.namespace },
          spec: component.spec ?? {},
        }),
      );
      return target;
    });
    const catalogPath = path.join(directory, 'catalog-info.yaml');
    fs.writeFileSync(
      catalogPath,
      stringify({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Location',
        metadata: { name: 'root' },
        spec: { targets },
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
});
