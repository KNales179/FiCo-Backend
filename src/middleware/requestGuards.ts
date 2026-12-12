import { NextFunction, Request, Response } from 'express'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Cross-site request forgery guard. The session cookie has to be
 * SameSite=None (the app and the API are on different sites), so a browser
 * would attach it to a form another website submits to the API. Any request
 * that changes something, sent with a session cookie, must therefore say it
 * came from one of Fico's own sites (Origin, or Referer as a fallback).
 * Requests without a session cookie (health checks, scripts) can't act as
 * anyone, so they pass, and still meet the normal sign-in checks.
 */
export const requireTrustedOrigin =
  (allowedOrigins: string[]) => (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method) || !req.cookies?.fico_session) return next()
    const origin = req.get('origin') ?? originOf(req.get('referer'))
    if (origin && allowedOrigins.includes(origin)) return next()
    return res.status(403).json({ success: false, message: 'Request blocked: it didn’t come from Fico' })
  }

const originOf = (url: string | undefined): string | undefined => {
  if (!url) return undefined
  try {
    return new URL(url).origin
  } catch {
    return undefined
  }
}

/**
 * Removes any key starting with "$" from what a client sent (body and route
 * params), at any depth. (The query string needs nothing: Express 5's simple
 * query parser never builds nested objects, so "?a[$ne]=x" stays a plain
 * key.) MongoDB reads such keys as operators, so a
 * value like { "$ne": null } in place of a plain string could otherwise turn
 * a lookup into "match anything". Fico never needs a "$" key from a client.
 */
export const stripMongoOperators = (req: Request, _res: Response, next: NextFunction) => {
  clean(req.body)
  clean(req.params)
  next()
}

const clean = (value: unknown, depth = 0): void => {
  if (!value || typeof value !== 'object' || depth > 20) return
  if (Array.isArray(value)) {
    value.forEach((v) => clean(v, depth + 1))
    return
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$')) {
      delete (value as Record<string, unknown>)[key]
    } else {
      clean((value as Record<string, unknown>)[key], depth + 1)
    }
  }
}
