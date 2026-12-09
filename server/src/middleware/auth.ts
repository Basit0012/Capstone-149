import type { RequestHandler } from 'express';
import type { ProfileRepository, TokenVerifier } from '../deps.js';
import { forbidden, unauthenticated } from '../lib/errors.js';
import type { UserRole } from '../types/domain.js';

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

/**
 * Verifies the Supabase access token and loads the caller's profile.
 * Role and permissions come from the profiles table, never from the token
 * payload or the request body.
 */
export function authenticate(tokens: TokenVerifier, profiles: ProfileRepository): RequestHandler {
  return async (req, _res, next) => {
    const match = BEARER.exec(req.get('authorization') ?? '');
    if (!match?.[1]) throw unauthenticated();

    const userId = await tokens.verify(match[1]);
    if (!userId) throw unauthenticated('Your session is invalid or has expired. Please sign in again.');

    const profile = await profiles.getById(userId);
    if (!profile) throw unauthenticated('No profile exists for this account');
    if (profile.accountStatus !== 'active') {
      throw forbidden('This account is suspended. Contact your administrator.');
    }

    req.auth = {
      userId: profile.id,
      email: profile.email,
      role: profile.role,
      canApprove: profile.canApprove,
      jurisdictionId: profile.jurisdictionId,
    };
    req.accessToken = match[1];
    next();
  };
}

/**
 * For endpoints open to everyone that can tailor their answer to a signed-in
 * caller: no Authorization header means anonymous; a header that is present
 * must be valid (a bad token is an error, not a silent downgrade).
 */
export function optionalAuthenticate(tokens: TokenVerifier, profiles: ProfileRepository): RequestHandler {
  const required = authenticate(tokens, profiles);
  return (req, res, next) => (req.get('authorization') ? required(req, res, next) : next());
}

/** Allows the request only if the authenticated role is in the list. */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw unauthenticated();
    if (!roles.includes(req.auth.role)) throw forbidden();
    next();
  };
}

/** Allows the request only if the caller holds explicit approval authority. */
export const requireApprover: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw unauthenticated();
  if (!req.auth.canApprove) throw forbidden('You do not hold approval authority');
  next();
};
