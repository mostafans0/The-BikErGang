// One error type for every expected failure. Routes throw these; the central
// error handler (middleware/errorHandler.ts) turns them into HTTP responses.
// Anything that is NOT an AppError is treated as a bug: logged in full on the
// server, reported to the client only as a generic 500.

export type FieldErrors = Record<string, string>

export class AppError extends Error {
  readonly status: number
  readonly code: string
  readonly fields?: FieldErrors

  constructor(status: number, code: string, message: string, fields?: FieldErrors) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export const badRequest = (message: string, fields?: FieldErrors) => new AppError(400, 'VALIDATION_FAILED', message, fields)
export const unauthorized = (message = 'Sign in to continue.') => new AppError(401, 'UNAUTHENTICATED', message)
export const forbidden = (message = 'You are not allowed to do that.') => new AppError(403, 'FORBIDDEN', message)
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found.`)
export const conflict = (message: string, fields?: FieldErrors) => new AppError(409, 'CONFLICT', message, fields)
