import type { NextFunction, Request, Response } from 'express'
import type { DecodedIdToken } from 'firebase-admin/auth'
import { adminAuth } from '../lib/firebase-admin.ts'

export interface AuthRequest extends Request {
  user?: DecodedIdToken
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
) => {
  if (!adminAuth) {
    return next()
  }
  const authHeader = req.headers.authorization
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim()
    if (token) {
      try {
        req.user = await adminAuth.verifyIdToken(token)
      } catch {
        // Anonymous session continues cleanly if token is absent or expired
      }
    }
  }
  next()
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  if (!adminAuth) {
    return res.status(503).json({ error: 'Account sign-in is not available right now.' })
  }
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sign-in required.' })
  }

  const token = authHeader.slice('Bearer '.length).trim()
  try {
    req.user = await adminAuth.verifyIdToken(token)
    next()
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' })
  }
}
