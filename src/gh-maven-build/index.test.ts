import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { suggestReactorPom } from './index.js';

jest.mock('yeoman-generator', () => ({
  __esModule: true,
  default: class {},
}));
jest.mock('../util/pd-helpers.js', () => ({
  writeJavaMavenFiles: jest.fn(),
}));

describe('Maven reactor discovery', () => {
  let directory: string;
  let component: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maven-reactor-'));
    component = path.join(directory, 'module');
    fs.mkdirSync(component);
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  it('finds the nearest ancestor POM for a component POM', () => {
    fs.writeFileSync(path.join(directory, 'pom.xml'), '');
    fs.writeFileSync(path.join(component, 'pom.xml'), '');
    expect(suggestReactorPom(component, '.', directory)).toBe('../pom.xml');
  });

  it('does not treat the component POM itself as a reactor POM', () => {
    fs.writeFileSync(path.join(component, 'pom.xml'), '');
    expect(suggestReactorPom(component, '.', directory)).toBeUndefined();
  });

  it('does not find a POM outside the repository', () => {
    fs.writeFileSync(path.join(component, 'pom.xml'), '');
    expect(
      suggestReactorPom(component, '.', path.dirname(directory)),
    ).toBeUndefined();
  });
});
