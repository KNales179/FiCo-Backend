import mongoose from 'mongoose'
import User from '../models/User.js'
import { notifyUser } from './notificationService.js'

/**
 * Per-account protection against password guessing. The per-IP rate limit
 * stops one device hammering the sign-in form; this stops many devices (or a
 * rotating proxy) quietly guessing one person's password: after
 * LOCK_AFTER wrong passwords or two-step codes in a row, that account can't
 * sign in for LOCK_MINUTES, whoever is trying, and its owner is told.
 */
export const LOCK_AFTER = 5
export const LOCK_MINUTES = 15

export const isLoginLocked = (user: { loginLockedUntil?: Date | null }): boolean =>
  Boolean(user.loginLockedUntil && user.loginLockedUntil.getTime() > Date.now())

export const lockedResponse = (user: { loginLockedUntil?: Date | null }) => {
  const minutes = Math.max(1, Math.ceil(((user.loginLockedUntil?.getTime() ?? 0) - Date.now()) / 60_000))
  return {
    success: false,
    code: 'LOGIN_LOCKED',
    message: `Too many wrong tries for this account. Sign-in is paused for ${minutes} more minute${minutes === 1 ? '' : 's'}.`,
  }
}

/** A wrong password or code: count it, and pause sign-in once there are too many. */
export const recordLoginFailure = async (userId: mongoose.Types.ObjectId | string): Promise<void> => {
  const updated = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { loginFailures: 1 } },
    { new: true, projection: { loginFailures: 1 } },
  )
  if (!updated || (updated.loginFailures ?? 0) < LOCK_AFTER) return
  const until = new Date(Date.now() + LOCK_MINUTES * 60_000)
  await User.updateOne({ _id: userId }, { $set: { loginFailures: 0, loginLockedUntil: until } })
  await notifyUser({
    userId,
    kind: 'ADMIN_NOTICE',
    title: 'Someone tried to sign in to your account',
    body: `There were ${LOCK_AFTER} wrong passwords or codes in a row, so Fico paused sign-in to your account for ${LOCK_MINUTES} minutes. If that was you, just wait and try again. If it wasn't, change your password and turn on two-step sign-in in Account.`,
    senderName: 'Fico',
    popup: true,
  })
}

/** Signed in: start counting from zero again. */
export const clearLoginFailures = async (user: {
  _id: mongoose.Types.ObjectId | string
  loginFailures?: number
  loginLockedUntil?: Date | null
}): Promise<void> => {
  if (!user.loginFailures && !user.loginLockedUntil) return
  await User.updateOne({ _id: user._id }, { $set: { loginFailures: 0, loginLockedUntil: null } })
}
