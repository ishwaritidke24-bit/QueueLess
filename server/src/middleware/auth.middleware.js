import jwt from 'jsonwebtoken';

function createAuthError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/**
 * Verifies the Bearer JWT and attaches the decoded identity to req.user.
 */
export function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(createAuthError(401, 'Authentication required'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(createAuthError(401, 'Authentication required'));
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return next(createAuthError(500, 'JWT configuration is missing'));
  }

  try {
    const decoded = jwt.verify(token, secret);
    req.user = {
      id: decoded.sub,
      role: decoded.role,
      isGuest: Boolean(decoded.isGuest),
      displayName: decoded.displayName ?? null,
    };
    return next();
  } catch {
    return next(createAuthError(401, 'Invalid or expired token'));
  }
}

/**
 * Restricts access to specific non-guest roles.
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(createAuthError(401, 'Authentication required'));
    }

    if (req.user.isGuest || !allowedRoles.includes(req.user.role)) {
      return next(createAuthError(403, 'Insufficient permissions'));
    }

    return next();
  };
}

/**
 * Blocks guest tokens from routes that require a registered user account.
 */
export function requireRegisteredUser(req, _res, next) {
  if (!req.user) {
    return next(createAuthError(401, 'Authentication required'));
  }

  if (req.user.isGuest) {
    return next(createAuthError(403, 'Registered account required'));
  }

  return next();
}
