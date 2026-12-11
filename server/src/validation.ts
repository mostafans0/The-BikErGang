// Shared request-validation helpers.
import { z } from 'zod'
import { notFound } from './errors.ts'

// Length in CHARACTERS (code points), which is how PostgreSQL's char_length()
// counts. JavaScript's string.length counts UTF-16 units, so "🏍" would be 2
// here and 1 in the database CHECK — the two layers must agree.
const chars = (s: string) => [...s].length

/** A trimmed text field with a character-length range. */
export function text(label: string, min: number, max: number) {
  return z
    .string({ error: `${label} is required.` })
    .trim()
    .refine((s) => chars(s) >= min, { error: min <= 1 ? `${label} is required.` : `${label} looks too short.` })
    .refine((s) => chars(s) <= max, { error: `${label} is too long.` })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

/** A record id from the URL. A malformed id cannot match anything: 404. */
export function idParam(value: unknown, what: string): string {
  if (!isUuid(value)) throw notFound(what)
  return value
}
