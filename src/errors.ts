/**
 * Error raised by the API backend.
 *
 * `status` is the HTTP status code (or `0` for a transport/network failure),
 * `code` is the stable machine-readable code returned by the API, and
 * `message` is the human-readable explanation.
 */
export class BeeApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "BeeApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Extra context attached to a CLI failure. */
export interface BeeCliErrorOptions {
  /** Machine-readable error code, when the CLI emitted one. */
  code?: string;
  /** Captured standard error, useful for diagnostics. */
  stderr?: string;
  /** Captured standard output, useful for diagnostics. */
  stdout?: string;
  cause?: unknown;
}

/**
 * Error raised by the CLI backend.
 *
 * `command` is the full invocation (`bee-cli --list-tools --json`), and
 * `exit_code` is the process exit code (`-1` when the process could not start).
 */
export class BeeCliError extends Error {
  readonly command: string;
  readonly exit_code: number;
  readonly code?: string;
  readonly stderr?: string;
  readonly stdout?: string;

  constructor(
    command: string,
    exit_code: number,
    message: string,
    options: BeeCliErrorOptions = {},
  ) {
    super(
      message,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "BeeCliError";
    this.command = command;
    this.exit_code = exit_code;
    if (options.code !== undefined) this.code = options.code;
    if (options.stderr !== undefined) this.stderr = options.stderr;
    if (options.stdout !== undefined) this.stdout = options.stdout;
  }
}
