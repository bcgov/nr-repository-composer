import Generator from 'yeoman-generator';
import type { BaseOptions } from 'yeoman-generator';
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
    const targets = String(
      (this.config as unknown as BackstageStorage).getPath(['spec', 'targets']),
    ).split(',');
    const docs = targets.map((target) => {
      return new BackstageStorage(
        this.rootGeneratorName(),
        BACKSTAGE_KIND_COMPONENT,
        undefined,
        this.destinationPath(target),
      );
    });

    const services: Service[] = docs.map((doc) => {
      const name = doc.getPath(['metadata', 'name']) as string;
      return {
        name,
        namespace:
          (doc.getPath(['metadata', 'namespace']) as string | undefined) ??
          'default',
        workflow: makeWorkflowBuildPublishPath(name),
        serviceNeeds: [],
      };
    });

    const jobs = new Set<string>();
    for (const service of services) {
      const job = service.name.toLowerCase();
      if (jobs.has(job)) {
        throw new Error(`Duplicate monorepo build job name: ${service.name}`);
      }
      jobs.add(job);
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
          const dependent = field === 'dependsOn' ? service : other;
          const dependency = field === 'dependsOn' ? other : service;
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

    this.fs.copyTpl(
      this.templatePath('build-release.yaml'),
      destinationGitPath(`.github/workflows/build-release.yaml`),
      {
        services,
      },
    );
  }

  end() {
    if (!this.options[OPTION_HEADLESS.name]) {
      outputReport(this, 'gh-common-mono-build', {});
    }
  }
}
