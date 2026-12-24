/** Errors that map directly to an HTTP status. Messages are safe to show to clients. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  /** Optional structured, client-safe detail (for example the validation report of a rejected import). */
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class AuthError extends HttpError {
  constructor(status: 401 | 403, code: "UNAUTHENTICATED" | "FORBIDDEN", message: string) {
    super(status, code, message);
    this.name = "AuthError";
  }
}
