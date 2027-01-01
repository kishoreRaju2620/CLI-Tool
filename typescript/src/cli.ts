import { resolveCliAction } from './config.js';
import { Logger, type Writer } from './logger.js';
import { readClicksFile } from './parser.js';
import { buildReport, formatJson, formatTable } from './report.js';
import { CliError } from './types.js';

export interface CliDependencies {
  readonly stdout?: Writer;
  readonly stderr?: Writer;
  readonly env?: NodeJS.ProcessEnv;
}

export async function runCli(
  argv: readonly string[],
  deps: CliDependencies = {},
): Promise<number> {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const env = deps.env ?? process.env;

  try {
    const action = resolveCliAction(argv, env);
    if (action.kind === 'help') {
      stdout.write(action.text);
      return 0;
    }

    const { config } = action;
    const logger = new Logger(config.logLevel, stderr);
    const fileResults = await Promise.all(
      config.files.map((filePath) =>
        readClicksFile(filePath, { strict: config.strict }, logger),
      ),
    );

    const report = buildReport(fileResults, config.sort);
    const output = config.format === 'json' ? formatJson(report) : formatTable(report);
    stdout.write(`${output}\n`);
    return 0;
  } catch (err) {
    if (err instanceof CliError) {
      stderr.write(`ERROR: ${err.message}\n`);
      return err.exitCode;
    }
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`ERROR: Unexpected failure: ${message}\n`);
    return 1;
  }
}
