/**
 * Operational error carrying an HTTP status code and optional error details.
 * Thrown by application code and translated into a JSON response by errorHandler.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly errors?: unknown;
  public readonly isOperational: boolean;

  constructor(message: string, statusCode = 500, errors?: unknown) {
    super(message);

    this.name = 'AppError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;

    Error.captureStackTrace(this, AppError);
  }
}
