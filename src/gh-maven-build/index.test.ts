import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { stringify } from 'yaml';
import {
  isMavenMonorepo,
  suggestReactorPom,
  validateReactorAnswers,
} from './index.js';
import { BackstageStorage } from '../util/backstage.storage.js';

jest.mock('yeoman-generator', () => ({
  __esModule: true,
  default: class {},
}));
jest.mock('../util/pd-helpers.js', () => ({
  writeJavaMavenFiles: jest.fn(),
}));

describe('Maven reactor configuration', () => {
  let directory: string;
  let component: string;
  const answers = {
    reactorPattern: true,
    reactorPom: '../pom.xml',
    pomRoot: '.',
    reactorDependencies: 'selected-only',
    mavenBuildCommand: 'clean package',
    type: 'service',
  };
  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-reactor-'));
    component = path.join(directory, 'module');
    fs.mkdirSync(component);
    fs.writeFileSync(path.join(directory, 'pom.xml'), '');
    fs.writeFileSync(path.join(component, 'pom.xml'), '');
  });
  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  it('suggests the nearest ancestor POM and accepts an explicit choice', () => {
    expect(suggestReactorPom(component, '.', directory)).toBe('../pom.xml');
    expect(() =>
      validateReactorAnswers(answers, component, directory),
    ).not.toThrow();
  });
  it('requires an explicit reactor dependency choice', () => {
    expect(() =>
      validateReactorAnswers(
        { ...answers, reactorDependencies: undefined },
        component,
        directory,
      ),
    ).toThrow(/Choose reactorDependencies/);
  });
  it.each([
    '--file pom.xml clean package',
    '-pl other package',
    'clean package -amd',
  ])('rejects conflicting reactor selection in %s', (mavenBuildCommand) => {
    expect(() =>
      validateReactorAnswers(
        { ...answers, mavenBuildCommand },
        component,
        directory,
      ),
    ).toThrow(/project-selection/);
  });
  it('rejects publishing a service to Maven', () => {
    expect(() =>
      validateReactorAnswers(
        { ...answers, mavenBuildCommand: 'clean deploy' },
        component,
        directory,
      ),
    ).toThrow(/must not deploy/);
  });
  it('rejects POMs outside the repository', () => {
    expect(() =>
      validateReactorAnswers(
        { ...answers, reactorPom: '../../pom.xml' },
        component,
        directory,
      ),
    ).toThrow(/inside the repository/);
  });
});

describe('Maven monorepo detection', () => {
  let directory: string;
  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-root-component-'));
  });
  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function catalog(location: boolean, enabled: boolean) {
    const component = {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'Component',
      metadata: { name: 'app' },
    };
    const docs = [component];
    if (location)
      docs.push({
        apiVersion: 'backstage.io/v1alpha1',
        kind: 'Location',
        metadata: { name: 'root' },
      });
    const file = path.join(directory, 'catalog-info.yaml');
    fs.writeFileSync(file, docs.map((doc) => stringify(doc)).join('---\n'));
    fs.writeFileSync(
      path.join(directory, 'catalog-composer.yaml'),
      stringify({
        apiVersion: 'composer.io.nrs.gov.bc.ca/v1',
        kind: 'NRComposer',
        spec: { answers: { mavenMonorepoHandoff: enabled } },
      }),
    );
    return new BackstageStorage('test', 'Component', undefined, file);
  }

  it('recognizes an opted-in root component with a Location', () => {
    expect(isMavenMonorepo(false, catalog(true, true))).toBe(true);
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])(
    'keeps root builds standalone without both Location and handoff: %s %s',
    (location, enabled) => {
      expect(isMavenMonorepo(false, catalog(location, enabled))).toBe(false);
    },
  );
});
