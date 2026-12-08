import Generator from 'yeoman-generator';
import type { BaseOptions } from 'yeoman-generator';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BACKSTAGE_FILENAME,
  BACKSTAGE_KIND_COMPONENT,
  BACKSTAGE_KIND_LOCATION,
} from '../util/yaml.js';
import { BackstageStorage } from '../util/backstage.storage.js';
import { destinationGitPath, ensureGitRepositoryRoot } from '../util/git.js';
import { makeWorkflowBuildPublishPath } from '../util/github.js';
import { OPTION_HEADLESS } from '../util/options.js';
import { outputReport } from '../util/report.js';

type Service = {
  name: string;
  namespace: string;
  workflow: string;
  serviceNeeds: string[];
  maven: boolean;
  library: boolean;
  configured: boolean;
  reactorGroup: boolean;
  catalogDir: string;
  pomRoot: unknown;
  reactorCatalogPoms: string[];
  mavenDependencies: string[];
};

export default class extends Generator {
  constructor(args: string | string[], opts: BaseOptions) {
    super(args as string[], opts);
    this.option(OPTION_HEADLESS);
  }

  override _getStorage(): any {
    return new BackstageStorage(
      this.rootGeneratorName(),
      BACKSTAGE_KIND_LOCATION,
      undefined,
      this.destinationPath(BACKSTAGE_FILENAME),
    );
  }

  initializing() {
    ensureGitRepositoryRoot(this.destinationRoot(), 'gh-common-mono-build');
  }

  // Generate common mono repo build files
  writing() {
    const config = this.config as unknown as BackstageStorage;
    const targets = String(config.getPath(['spec', 'targets'])).split(',');
    if (
      config.getPath('mavenMonorepoHandoff') === true &&
      config.hasGenerator('gh-maven-build') &&
      config.kindDocs(BACKSTAGE_KIND_COMPONENT).length > 0 &&
      !targets.some(
        (target) =>
          path.resolve(this.destinationPath(target)) ===
          path.resolve(this.destinationPath(BACKSTAGE_FILENAME)),
      )
    ) {
      targets.unshift(BACKSTAGE_FILENAME);
    }
    const docs = targets.map((target) => {
      return new BackstageStorage(
        this.rootGeneratorName(),
        BACKSTAGE_KIND_COMPONENT,
        undefined,
        this.destinationPath(target),
      );
    });

    const services: Service[] = docs.map((doc, index) => {
      const name = doc.getPath(['metadata', 'name']) as string;
      const maven = doc.hasGenerator('gh-maven-build');
      const library = doc.getPath(['spec', 'type']) === 'library';
      const catalogDir = path.dirname(this.destinationPath(targets[index]));
      const pomRoot = doc.getPath('pomRoot') ?? '.';
      return {
        name,
        namespace:
          (doc.getPath(['metadata', 'namespace']) as string | undefined) ??
          'default',
        workflow: makeWorkflowBuildPublishPath(name),
        serviceNeeds: [],
        maven,
        library,
        configured: [
          'gh-maven-build',
          'gh-nodejs-build',
          'gh-docker-build',
        ].some((generator) => doc.hasGenerator(generator)),
        reactorGroup:
          maven &&
          library &&
          doc.getPath('reactorPattern') === true &&
          doc.getPath('reactorDependencies') === 'also-make',
        catalogDir,
        pomRoot,
        reactorCatalogPoms: [],
        mavenDependencies: [],
      };
    });

    const mavenHandoff = config.getPath('mavenMonorepoHandoff') ?? false;
    const manualSnapshots =
      config.getPath('mavenPublishManualSnapshots') ?? false;
    const prSnapshots = config.getPath('mavenPublishPrSnapshots') ?? false;
    const configuredBuildsOnly =
      config.getPath('configuredBuildsOnly') ?? false;
    for (const [name, value] of [
      ['mavenMonorepoHandoff', mavenHandoff],
      ['mavenPublishManualSnapshots', manualSnapshots],
      ['mavenPublishPrSnapshots', prSnapshots],
      ['configuredBuildsOnly', configuredBuildsOnly],
    ] as const) {
      if (typeof value !== 'boolean') {
        throw new Error(`${name} must be a boolean`);
      }
    }

    const jobs = new Set<string>();
    for (const service of services) {
      const job = service.name.toLowerCase();
      if (jobs.has(job)) {
        throw new Error(`Duplicate monorepo build job name: ${service.name}`);
      }
      jobs.add(job);
    }

    for (const [index, doc] of docs.entries()) {
      const publish = doc.getPath([
        'metadata',
        'annotations',
        'composer.io.nrs.gov.bc.ca/maven-publish',
      ]);
      if (publish !== undefined) {
        throw new Error(
          `${services[index].name}: legacy maven-publish reactor grouping is no longer supported; configure a Maven build for each component and remove the annotation`,
        );
      }
    }

    for (const [index, doc] of docs.entries()) {
      const service = services[index];
      for (const field of ['dependsOn', 'dependencyOf'] as const) {
        const refs = doc.getPath(['spec', field], 'json');
        if (refs === undefined) continue;
        if (!Array.isArray(refs)) {
          throw new Error(`${service.name} spec.${field} must be an array`);
        }
        for (const ref of refs) {
          const parts =
            typeof ref === 'string'
              ? /^([^:/\s]+):(?:([^:/\s]+)\/)?([^:/\s]+)$/.exec(ref)
              : null;
          if (!parts) {
            throw new Error(
              `Invalid ${service.name} spec.${field} entity reference: ${String(ref)}`,
            );
          }
          const [, kind, namespace = service.namespace, name] = parts;
          if (kind.toLowerCase() !== 'component') continue;
          const other = services.find(
            (candidate) =>
              candidate.name.toLowerCase() === name.toLowerCase() &&
              candidate.namespace.toLowerCase() === namespace.toLowerCase(),
          );
          if (!other) continue;
          const dependentEntity = field === 'dependsOn' ? service : other;
          const dependencyEntity = field === 'dependsOn' ? other : service;
          if (dependentEntity === dependencyEntity) {
            throw new Error(
              `Circular monorepo build dependency: ${service.name}`,
            );
          }
          const dependent = dependentEntity;
          const dependency = dependencyEntity;
          if (!dependent.serviceNeeds.includes(dependency.name)) {
            dependent.serviceNeeds.push(dependency.name);
          }
        }
      }
    }

    const visited = new Set<string>();
    const visiting = new Set<string>();
    function checkCycles(service: Service) {
      if (visiting.has(service.name)) {
        throw new Error(`Circular monorepo build dependency: ${service.name}`);
      }
      if (visited.has(service.name)) return;
      visiting.add(service.name);
      for (const name of service.serviceNeeds) {
        const dependency = services.find(
          (candidate) => candidate.name === name,
        );
        if (!dependency) {
          throw new Error(`Monorepo build dependency not found: ${name}`);
        }
        checkCycles(dependency);
      }
      visiting.delete(service.name);
      visited.add(service.name);
    }
    for (const service of services) {
      checkCycles(service);
    }

    let buildServices = services;
    if (configuredBuildsOnly) {
      if (!mavenHandoff && services.some((service) => service.reactorGroup)) {
        throw new Error(
          'Configured reactor builds require mavenMonorepoHandoff',
        );
      }
      const owners = new Map<string, Service>();
      const byName = new Map(
        services.map((service) => [service.name, service]),
      );
      for (const group of services.filter((service) => service.reactorGroup)) {
        const collect = (name: string) => {
          const dependency = byName.get(name);
          if (!dependency)
            throw new Error(`Build dependency not found: ${name}`);
          if (dependency.configured) {
            if (dependency.maven && dependency.library) {
              throw new Error(
                `${name} has its own Maven build and is also upstream of ${group.name}; this could publish it twice`,
              );
            }
            return;
          }
          if (!dependency.library) {
            throw new Error(
              `${name} has no build generator and is not a library`,
            );
          }
          const owner = owners.get(name);
          if (owner && owner !== group) {
            throw new Error(`${name} belongs to more than one reactor build`);
          }
          if (owner) return;
          if (
            typeof dependency.pomRoot !== 'string' ||
            path.isAbsolute(dependency.pomRoot)
          ) {
            throw new Error(`${name}: pomRoot must be relative to the catalog`);
          }
          const pom = path.resolve(
            dependency.catalogDir,
            dependency.pomRoot,
            'pom.xml',
          );
          const relativePom = path.relative(this.destinationRoot(), pom);
          if (
            relativePom === '..' ||
            relativePom.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relativePom) ||
            /[\r\n]/.test(relativePom) ||
            !fs.existsSync(pom) ||
            !fs.statSync(pom).isFile()
          ) {
            throw new Error(
              `${name}: catalog POM must be a file inside the repository`,
            );
          }
          const realRoot = fs.realpathSync(this.destinationRoot());
          const realPom = path.relative(realRoot, fs.realpathSync(pom));
          if (
            realPom === '..' ||
            realPom.startsWith(`..${path.sep}`) ||
            path.isAbsolute(realPom)
          ) {
            throw new Error(
              `${name}: catalog POM must be a file inside the repository`,
            );
          }
          owners.set(name, group);
          group.reactorCatalogPoms.push(relativePom);
          for (const upstream of dependency.serviceNeeds) collect(upstream);
        };
        for (const dependency of group.serviceNeeds) collect(dependency);
      }
      buildServices = services.filter((service) => service.configured);
      if (buildServices.length === 0) {
        throw new Error('No components have a configured build generator');
      }
      for (const service of buildServices) {
        const needs = new Set<string>();
        for (const name of service.serviceNeeds) {
          const dependency = byName.get(name);
          const owner = owners.get(name);
          if (!dependency)
            throw new Error(`Build dependency not found: ${name}`);
          if (!dependency.configured && !owner) {
            throw new Error(`${name} has no build generator or reactor build`);
          }
          const resolved = owner ?? dependency;
          if (resolved !== service) needs.add(resolved.name);
        }
        service.serviceNeeds = [...needs];
      }
      visited.clear();
      visiting.clear();
      for (const service of buildServices) checkCycles(service);
    }

    if (mavenHandoff) {
      for (const service of buildServices.filter(
        (candidate) => candidate.maven,
      )) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(service.name)) {
          throw new Error(`Invalid Maven artifact job name: ${service.name}`);
        }
        const seen = new Set<string>();
        const collect = (name: string) => {
          if (seen.has(name)) return;
          seen.add(name);
          const dependency = buildServices.find(
            (candidate) => candidate.name === name,
          );
          if (!dependency)
            throw new Error(`Monorepo build dependency not found: ${name}`);
          for (const upstream of dependency.serviceNeeds) collect(upstream);
          if (dependency.maven && dependency.library) {
            service.mavenDependencies.push(dependency.name);
          }
        };
        for (const dependency of service.serviceNeeds) collect(dependency);
      }
    }

    this.fs.copyTpl(
      this.templatePath('build-release.yaml'),
      destinationGitPath(`.github/workflows/build-release.yaml`),
      {
        services: buildServices,
        mavenHandoff,
        manualSnapshots,
        prSnapshots,
      },
    );
  }

  end() {
    if (!this.options[OPTION_HEADLESS.name]) {
      outputReport(this, 'gh-common-mono-build', {});
    }
  }
}
