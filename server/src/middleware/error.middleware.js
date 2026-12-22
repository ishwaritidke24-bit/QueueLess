/**
 * Handles requests to undefined routes by forwarding a 404 error.
 */
export function notFoundHandler(req, _res, next) {
  const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
}

/**
 * Centralized Express error-handling middleware.
 * Sends a consistent JSON error response and hides internal details in production.
 */
export function errorHandler(err, _req, res, _next) {
  const rawStatus = err.statusCode ?? err.status ?? 500;
  const statusCode =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600
      ? rawStatus
      : 500;

  const isDevelopment = process.env.NODE_ENV === 'development';
  const isProduction = process.env.NODE_ENV === 'production';

  const message =
    isProduction && statusCode >= 500
      ? 'Internal server error'
      : err.message || 'Internal server error';

  const response = {
    success: false,
    message,
  };

  if (isDevelopment && err.stack) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
}
