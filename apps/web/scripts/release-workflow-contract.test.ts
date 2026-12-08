import { describe, expect, it } from 'bun:test';

const repositoryRoot = new URL('../../../', import.meta.url);

const readWorkflow = (name: string): Promise<string> =>
  globalThis.Bun.file(
    new URL(`.github/workflows/${name}`, repositoryRoot),
  ).text();

const extractRunScript = (workflow: string, stepName: string): string => {
  const stepStart = workflow.indexOf(`      - name: ${stepName}\n`);
  if (stepStart === -1) {
    throw new Error(`Workflow step not found: ${stepName}`);
  }
  const runStart = workflow.indexOf('        run: |\n', stepStart);
  if (runStart === -1) {
    throw new Error(`Workflow step has no run script: ${stepName}`);
  }
  const lines = workflow
    .slice(runStart + '        run: |\n'.length)
    .split('\n');
  const scriptLines: Array<string> = [];
  for (const line of lines) {
    if (!(line.startsWith('          ') || line.length === 0)) {
      break;
    }
    scriptLines.push(line.slice(10));
  }
  return scriptLines.join('\n');
};

const producer = await readWorkflow('publish-container.yml');
const rollBack = await readWorkflow('roll-back.yml');
const githubExpression = (expression: string): string =>
  `\${{ ${expression} }}`;

const buildJob = producer.slice(
  producer.indexOf('  build:'),
  producer.indexOf('  release:'),
);
const releaseJob = producer.slice(producer.indexOf('  release:'));
const releaseQueue = [
  '    concurrency:',
  '      group: app-release-punktlandung',
  '      cancel-in-progress: false',
  '      queue: max',
].join('\n');
const releasePermissions = [
  '    permissions:',
  '      contents: read',
  '      id-token: write',
  '      packages: write',
].join('\n');
const knownHost =
  'known-host: prod-1.vornholt.online ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFkom7Y24gnBa9X+gUDBZvlCnXiuKTo87ROOtlMpgNH5';
const canonicalRepository = "github.repository == 'davidvornholt/punktlandung'";
const mainRef = "github.ref == 'refs/heads/main'";

describe('production image build', () => {
  it('runs only for pushes to main, never for pull request code', () => {
    expect(producer).toContain(
      'on:\n  push:\n    branches:\n      - main\n\npermissions: {}',
    );
    expect(producer).not.toContain('pull_request');
  });

  it('builds the pushed commit beside the gate with its revision bound', () => {
    expect(buildJob).toContain("    if: github.event_name == 'push'");
    expect(buildJob).not.toContain('needs:');
    expect(buildJob).toContain(
      `org.opencontainers.image.revision=${githubExpression('github.sha')}`,
    );
    expect(buildJob).toContain('provenance: false');
    expect(buildJob).not.toContain('id-token');
  });

  it('publishes a clean reproducible build that reads no layer cache', () => {
    expect(buildJob).toContain(
      `build-args: SOURCE_DATE_EPOCH=${githubExpression('steps.source.outputs.epoch')}`,
    );
    expect(buildJob).toContain(
      'outputs: type=image,rewrite-timestamp=true,oci-mediatypes=false',
    );
    expect(buildJob).toContain(
      'driver-opts: image=moby/buildkit:v0.33.0@sha256:6c2fa84a6b61ccd72899dde4239f8d5717f05f9a8ca6f3cad185fb1a95a94de3',
    );
    expect(producer).not.toContain('cache-from:');
  });

  it('writes the layer cache that pull request preview builds read', () => {
    expect(buildJob).toContain(
      'cache-to: type=registry,ref=ghcr.io/davidvornholt/punktlandung:buildcache,mode=max,image-manifest=true,oci-mediatypes=true,compression=zstd',
    );
  });
});

describe('production release and roll back', () => {
  it('releases only the gated exact commit digest through the queued host action', () => {
    expect(releaseJob).toContain('    needs:\n      - gate\n      - build');
    expect(releaseJob).toContain(
      [
        '    if: >-',
        `      ${canonicalRepository} &&`,
        `      ${mainRef} &&`,
        '      needs.gate.outputs.gated-sha == github.sha\n',
      ].join('\n'),
    );
    expect(releaseJob).toContain(releasePermissions);
    expect(releaseJob).toContain(releaseQueue);
    expect(releaseJob).toContain('          persist-credentials: false');
    expect(releaseJob).toContain(`ref: ${githubExpression('github.sha')}`);
    expect(releaseJob).toContain('uses: ./.github/actions/app-release');
    expect(releaseJob).toContain('          unit: punktlandung');
    expect(releaseJob).toContain(knownHost);
    expect(releaseJob).toContain(
      `images: punktlandung@${githubExpression('needs.build.outputs.digest')}`,
    );
  });

  it('moves main only to a digest the host reports as live', () => {
    const moveMain = extractRunScript(
      producer,
      'Point the main tag at the released image',
    );

    const moveMainStep = releaseJob.slice(
      releaseJob.indexOf(
        '      - name: Point the main tag at the released image\n',
      ),
    );

    expect(moveMainStep).toStartWith(
      [
        '      - name: Point the main tag at the released image',
        "        if: steps.release.outputs.result == 'released' || steps.release.outputs.result == 'unchanged'",
      ].join('\n'),
    );
    expect(moveMain).toContain(
      'test "$(jq -er .punktlandung.digest <<<"$APPS_JSON")" = "$BUILD_DIGEST"',
    );
    expect(moveMain).toContain('test "$resolved" = "$BUILD_DIGEST"');
  });

  it('no longer announces images to an infrastructure repository', () => {
    expect(producer).not.toContain('IMAGE_PROMOTION');
    expect(producer).not.toContain('image-bump');
    expect(producer).not.toContain('create-github-app-token');
  });

  it('rolls back from main of this repository in the same queue as releases', () => {
    expect(rollBack).toContain('name: Roll back');
    expect(rollBack).toContain('on:\n  workflow_dispatch:\n\npermissions: {}');
    expect(rollBack).toContain(
      `\njobs:\n  roll-back:\n    if: ${canonicalRepository} && ${mainRef}\n`,
    );
    expect(rollBack).toContain(releasePermissions);
    expect(rollBack).toContain(releaseQueue);
    expect(rollBack).toContain('          ref: main');
    expect(rollBack).toContain('          command: rollback');
    expect(rollBack).toContain(knownHost);
  });
});
