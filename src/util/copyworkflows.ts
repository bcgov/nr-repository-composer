import path from 'path';
import * as fs from 'node:fs';
import ejs from 'ejs';
import { destinationGitPath, relativeGitPath } from './git.js';
import { scanRepositoryForComponents, hasGeneratorInDoc } from './yaml.js';
import {
  makeWorkflowBuildPublishFile,
  makeWorkflowDeployFile,
} from '../util/github.js';
import { BaseGenerator } from './base-generator.js';

const COMMON_GH_TEMPLATE_PATH = '../../util/gh-workflow-template';
const COMMON_PD_TEMPLATE_PATH = '../../util/pd-template';
const README_TEMPLATES = [
  {
    name: 'README.md.tpl',
    path: '../../util/pd-template/gh-docs/README.md.tpl',
    markerName: 'README.md.tpl',
  },
  {
    name: 'README-buildenv.md.tpl',
    path: '../../util/pd-template/gh-docs/README-buildenv.md.tpl',
    markerName: 'README-buildenv.md.tpl',
  },
  {
    name: 'README-localenv.md.tpl',
    path: '../../util/pd-template/gh-docs/README-localenv.md.tpl',
    markerName: 'README-localenv.md.tpl',
  },
];

export function rmIfExists(generator, path) {
  if (generator.fs.exists(path)) {
    generator.fs.delete(path);
  }
}

export function copyCommonBuildWorkflows(generator: BaseGenerator, answers) {
  const relativePath = relativeGitPath();
  const brokerJwt = answers.clientId.trim()
    ? `broker-jwt:${answers.clientId.trim()}`.replace(/[^a-zA-Z0-9_]/g, '_')
    : 'BROKER_JWT';

  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/check-build-artifact.yaml`,
    ),
    destinationGitPath('.github/workflows/check-build-artifact.yaml'),
    {
      gitHubProjectSlug: answers.gitHubProjectSlug,
    },
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/build-intention.json`),
    destinationGitPath(
      `.github/workflows/build-intention-${answers.serviceName}.json`,
    ),
    {
      projectName: answers.projectName,
      serviceName: answers.serviceName,
      license: answers.license,
      packageArchitecture: answers.packageArchitecture,
      packageType: answers.packageType,
    },
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/build-intention.sh`),
    destinationGitPath(
      `.github/workflows/build-intention-${answers.serviceName}.sh`,
    ),
    {
      serviceName: answers.serviceName,
      relativePath,
    },
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/preflight.yaml`),
    destinationGitPath('.github/workflows/preflight.yaml'),
    {
      brokerJwt,
    },
  );
  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/check-token.yaml`),
    destinationGitPath('.github/workflows/check-token.yaml'),
    {
      brokerJwt,
      customRunner: answers.customRunner,
    },
  );
  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/version-detect.yaml`),
    destinationGitPath('.github/actions/version-detect/action.yaml'),
    {
      gitHubProjectSlug: answers.gitHubProjectSlug,
    },
  );
  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/pull-static-artifacts.yaml`,
    ),
    destinationGitPath('.github/actions/pull-static-artifacts/action.yaml'),
  );
  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/oci-publish.yaml`),
    destinationGitPath('.github/actions/oci-publish/action.yaml'),
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_PD_TEMPLATE_PATH}/env.sh`),
    destinationGitPath('env.sh'),
    {},
    { mode: 0o755 } as any,
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_PD_TEMPLATE_PATH}/env-build.sh`),
    destinationGitPath(path.join(relativePath, '.env-build.sh')),
    {
      projectName: answers.projectName,
      serviceName: answers.serviceName,
      pomRoot: answers.pomRoot
        ? path.join(relativePath, answers.pomRoot)
        : undefined,
      toolsLocalBuildSecrets: answers.toolsLocalBuildSecrets,
      artifactRepositoryPath: answers.artifactRepositoryPath,
      publishArtifactSuffix: answers.publishArtifactSuffix,
      publishDirectory: path.join(
        relativePath,
        answers.publishBaseDirectory ?? '.',
      ),
    },
    { mode: 0o755 } as any,
  );

  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/check-release-package.yaml`,
    ),
    destinationGitPath(`.github/workflows/check-release-package.yaml`),
    {
      customRunner: answers.customRunner,
    },
  );

  // Only application components publish OCI packages.
  const allServiceNames = Array.from(
    new Set([
      ...scanRepositoryForComponents()
        .filter((s) => s.doc.getIn(['spec', 'type']) !== 'library')
        .map((s) => s.doc.getIn(['metadata', 'name']) || s.name),
      ...(answers.type === 'library' ? [] : [answers.serviceName]),
    ]),
  );

  if (allServiceNames.length > 0) {
    generator.fs.copyTpl(
      generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/delete-pr-image.yaml`),
      destinationGitPath('.github/workflows/delete-pr-image.yaml'),
      {
        gitHubProjectSlug: answers.gitHubProjectSlug,
        services: allServiceNames,
      },
    );

    generator.fs.copyTpl(
      generator.templatePath(
        `${COMMON_GH_TEMPLATE_PATH}/delete-pre-packages.yaml`,
      ),
      destinationGitPath('.github/workflows/delete-pre-packages.yaml'),
      {
        gitHubProjectSlug: answers.gitHubProjectSlug,
        services: allServiceNames,
      },
    );
  }

  // Clean up old files if they exist (may remove in future)
  rmIfExists(
    generator,
    destinationGitPath('.github/workflows/build-intention.json'),
  );
  rmIfExists(
    generator,
    destinationGitPath('.github/workflows/build-intention.sh'),
  );
}

export function copyCommonDeploymentConfigWorkflow(
  brokerJwt,
  generator,
  answers,
  additionalPaths: string[] = [],
) {
  generator.writingBackstage(); // Write the answers before checking the files on disk
  const services = scanRepositoryForComponents().filter(
    (service) => service.doc.getIn(['spec', 'type']) !== 'library',
  );
  const allPaths = new Set(additionalPaths);
  allPaths.add('catalog-info.yaml'); // Always include root catalog-info.yaml for scanning
  for (const service of services) {
    const configPaths = service.composerDoc.getIn([
      'spec',
      'answers',
      'deploymentConfigPaths',
    ]);
    if (configPaths) {
      const serviceDir = path.dirname(service.path);
      allPaths.add(service.path);
      String(configPaths)
        .split(',')
        .map((p) => path.join(serviceDir, p.trim()))
        .filter(Boolean)
        .forEach((p) => allPaths.add(p));
    }
  }
  const deploymentConfigPaths = [...allPaths].join(' ');

  // Build service tuples for the build-dc.json template
  const dcServices = services.map((s, index) => ({
    index,
    projectName:
      s.composerDoc.getIn(['spec', 'answers', 'deploymentProjectName']) ||
      s.doc.getIn(['spec', 'system']) ||
      answers.projectName,
    serviceName: s.doc.getIn(['metadata', 'name']) || s.name,
    tokenEnvVar: `ACTION_TOKEN_DCBUILD_${index}`,
  }));

  if (deploymentConfigPaths) {
    generator.fs.copyTpl(
      generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/oci-publish.yaml`),
      destinationGitPath('.github/actions/oci-publish/action.yaml'),
    );
    generator.fs.copyTpl(
      generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/build-dc.json`),
      destinationGitPath(`.github/workflows/build-dc.json`),
      {
        customRunner: answers.customRunner,
      },
    );
    generator.fs.copyTpl(
      generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/build-dc.sh`),
      destinationGitPath(`.github/workflows/build-dc.sh`),
      {
        services: dcServices,
        license: answers.license,
      },
    );
    generator.fs.copyTpl(
      generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/build-dc.yaml`),
      destinationGitPath(`.github/workflows/build-dc.yaml`),
      {
        brokerJwt,
        services: dcServices,
        deploymentConfigPaths,
        deployType: answers.deployType,
        gitHubProjectSlug: answers.gitHubProjectSlug,
        customRunner: answers.deploymentConfigRunner || answers.customRunner,
      },
    );
  }
}

export function copyCommonDeployWorkflows(generator, answers) {
  const relativePath = relativeGitPath();
  const JENKINS_DIR = '.jenkins';

  const brokerJwt = answers.clientId.trim()
    ? `broker-jwt:${answers.clientId.trim()}`.replace(/[^a-zA-Z0-9_]/g, '_')
    : 'BROKER_JWT';

  copyCommonDeploymentConfigWorkflow(brokerJwt, generator, answers, [
    JENKINS_DIR,
  ]);

  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/check-build-artifact.yaml`,
    ),
    destinationGitPath('.github/workflows/check-build-artifact.yaml'),
    {
      gitHubProjectSlug: answers.gitHubProjectSlug,
    },
  );

  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/check-deploy-job-status.sh`,
    ),
    destinationGitPath('.github/workflows/check-deploy-job-status.sh'),
  );

  generator.fs.copyTpl(
    generator.templatePath(
      `${COMMON_GH_TEMPLATE_PATH}/deployment-intention.json`,
    ),
    destinationGitPath(
      `${JENKINS_DIR}/${answers.serviceName}-deployment-intention.json`,
    ),
    {
      projectName: answers.projectName,
      serviceName: answers.serviceName,
    },
  );

  generator.fs.copyTpl(
    generator.templatePath(`${COMMON_GH_TEMPLATE_PATH}/run-deploy.yaml`),
    destinationGitPath(
      `.github/workflows/run-deploy-${answers.serviceName}.yaml`,
    ),
    {
      serviceName: answers.serviceName,
      artifactSrc: answers.artifactSrc,
      brokerJwt,
      buildWorkflowFile: makeWorkflowBuildPublishFile(answers.serviceName),
      relativePath,
      deployWorkflowFile: makeWorkflowDeployFile(answers.serviceName),
    },
  );

  // Clean up old files if they exist (may remove in future)
  rmIfExists(
    generator,
    generator.destinationPath('.jenkins/deployment-intention.json'),
  );
}

/**
 * Update a section of README with rendered template content
 * @param {string} readmeContent - Existing README content (or empty string if file doesn't exist)
 * @param {string} templateContent - Rendered template content
 * @param {string} markerName - Template marker name (e.g., 'README.md.tpl')
 * @returns {string} Updated README content
 */
function updateReadmeSection(readmeContent, templateContent, markerName) {
  const markerPattern = `<!-- ${markerName}:START -->.*<!-- ${markerName}:END -->`;
  const markerRegex = new RegExp(markerPattern, 'gs');

  if (!readmeContent) {
    // If content is empty, start with the template
    return templateContent;
  }

  if (!markerRegex.test(readmeContent)) {
    // If markers don't exist, append
    return readmeContent + '\n' + templateContent;
  }

  // If markers exist, replace (preserve surrounding content)
  return readmeContent.replace(markerRegex, templateContent.trim());
}

/**
 * Update README with Polaris Pipeline guide
 * Scans repository for services and build information, then updates README
 * with content from multiple templates (README.md.tpl, README-buildenv.md.tpl, README-localenv.md.tpl)
 */
export function updateReadmeWithPipelineGuide(generator) {
  const services = scanRepositoryForComponents();

  const templateData = {
    hasMavenBuild:
      generator._getGeneratorName() == 'gh-maven-build' ||
      services.some((s) => hasGeneratorInDoc(s.composerDoc, 'gh-maven-build')),
    services: services.map((service) => ({
      ...service,
      type: service.doc.getIn(['spec', 'type']),
      hasMaven: hasGeneratorInDoc(service.composerDoc, 'gh-maven-build'),
      hasBuild: ['gh-maven-build', 'gh-nodejs-build', 'gh-docker-build'].some(
        (name) => hasGeneratorInDoc(service.composerDoc, name),
      ),
      directory: path.dirname(service.path),
    })),
    isMonorepo: services.length > 1,
  };

  const readmePath = destinationGitPath('README.md');

  // Read the existing README content once (or empty string if it doesn't exist)
  let readmeContent = '';
  if (fs.existsSync(readmePath)) {
    readmeContent = fs.readFileSync(readmePath, 'utf8');
  }

  // Process each template and accumulate changes
  for (const template of README_TEMPLATES) {
    const readmeTemplatePath = generator.templatePath(template.path);

    if (!fs.existsSync(readmeTemplatePath)) {
      continue; // Skip if template doesn't exist
    }

    const templateContent = fs.readFileSync(readmeTemplatePath, 'utf8');
    const rendered = ejs.render(templateContent, templateData);

    // Update content in memory
    readmeContent = updateReadmeSection(
      readmeContent,
      rendered,
      template.markerName,
    );
  }

  // Write the file once with all accumulated changes
  generator.fs.write(readmePath, readmeContent);
}
