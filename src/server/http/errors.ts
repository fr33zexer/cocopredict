/** Errors that map directly to an HTTP status. Messages are safe to show to clients. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export class AuthError extends HttpError {
  constructor(status: 401 | 403, code: "UNAUTHENTICATED" | "FORBIDDEN", message: string) {
    super(status, code, message);
    this.name = "AuthError";
  }
}
