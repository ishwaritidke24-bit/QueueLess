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
  let rawStatus = err.statusCode ?? err.status ?? 500;
  let message = err.message || 'Internal server error';

  if (err.code === 11000) {
    rawStatus = 409;
    message = 'Duplicate resource conflict';
  } else if (err.name === 'ValidationError' || err.name === 'CastError') {
    rawStatus = 400;
  }

  const statusCode =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600
      ? rawStatus
      : 500;

  const isDevelopment = process.env.NODE_ENV === 'development';
  const isProduction = process.env.NODE_ENV === 'production';

  const responseMessage =
    isProduction && statusCode >= 500 ? 'Internal server error' : message;

  const response = {
    success: false,
    message: responseMessage,
  };

  if (Array.isArray(err.details) && err.details.length > 0) {
    response.details = err.details;
  }

  if (isDevelopment && err.stack) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
}
