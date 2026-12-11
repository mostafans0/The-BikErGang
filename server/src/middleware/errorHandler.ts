// Centralised error handling. Every route funnels failures here, so the shape
// of an error response — and what is and is not disclosed — is decided in one
// place:
//
//   { "error": { "code": "...", "message": "...", "fields": { ... } }, "requestId": "..." }
//
// Expected failures (AppError, malformed JSON, known database constraint
// violations) get their real status and a safe message. Anything else is a bug:
// the full error is logged server-side with the request id, and the client gets
// a generic 500 with NO stack trace, SQL, or internal detail.
import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { PG_CHECK_VIOLATION, pgCode } from '../db.ts'
import { AppError, type FieldErrors } from '../errors.ts'
import type { Logger } from './requestLogger.ts'

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}.`))
}

/** Zod issues → { field: message } (first message per field). */
export function fieldErrors(err: ZodError): FieldErrors {
  const out: FieldErrors = {}
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_'
    if (!(key in out)) out[key] = issue.message
  }
  return out
}

export function errorHandler(log: Logger) {
  // Express recognises an error handler by its four arguments.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let status = 500
    let code = 'INTERNAL_ERROR'
    let message = 'Something went wrong on our side. Please try again.'
    let fields: FieldErrors | undefined

    if (err instanceof AppError) {
      ;({ status, code, message, fields } = err)
    } else if (err instanceof ZodError) {
      status = 400
      code = 'VALIDATION_FAILED'
      message = 'Some fields are invalid.'
      fields = fieldErrors(err)
    } else if (isBodyParseError(err)) {
      // express.json() failures, each with its proper status.
      if (err.type === 'entity.too.large') {
        ;[status, code, message] = [413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.']
      } else if (err.type === 'entity.parse.failed') {
        ;[status, code, message] = [400, 'INVALID_JSON', 'Request body is not valid JSON.']
      } else if (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported') {
        ;[status, code, message] = [415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body encoding is not supported.']
      } else {
        ;[status, code, message] = [400, 'BAD_REQUEST', 'Request body could not be read.']
      }
    } else if (pgCode(err) === PG_CHECK_VIOLATION) {
      // A database CHECK rejected a value the request validation let through.
      status = 400
      code = 'VALIDATION_FAILED'
      message = 'A value is outside the allowed range.'
    }

    if (status >= 500) {
      // Full detail for us; nothing sensitive for the client.
      log({
        level: 'error',
        time: new Date().toISOString(),
        requestId: req.id,
        msg: 'unhandled error',
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      })
    }
    res.status(status).json({ error: { code, message, ...(fields ? { fields } : {}) }, requestId: req.id })
  }
}

function isBodyParseError(err: unknown): err is { type: string } {
  if (typeof err !== 'object' || err === null || !('type' in err)) return false
  const type = (err as { type: unknown }).type
  return typeof type === 'string' && /^(entity|charset|encoding|request)\./.test(type)
}
