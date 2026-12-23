import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

interface ErrorResponseBody {
  success: false;
  message: string;
  errors?: unknown;
  stack?: string;
}

interface DuplicateKeyError {
  code: number;
  keyValue?: Record<string, unknown>;
  keyPattern?: Record<string, unknown>;
}

const isProduction = env.NODE_ENV === 'production';

function isDuplicateKeyError(error: unknown): error is DuplicateKeyError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function isBodyParserSyntaxError(error: unknown): error is SyntaxError & { status: number } {
  return (
    error instanceof SyntaxError &&
    'status' in error &&
    (error as { status?: unknown }).status === 400 &&
    'body' in error
  );
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  let statusCode = 500;
  let message = 'Internal server error';
  let errors: unknown;

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    message = error.message;
    errors = error.errors;
  } else if (error instanceof ZodError) {
    statusCode = 400;
    message = 'Validation failed';
    errors = error.issues.map((issue) => ({
      field: issue.path.map(String).join('.') || undefined,
      message: issue.message,
    }));
  } else if (error instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    message = 'Validation failed';
    errors = Object.values(error.errors).map((fieldError) => ({
      field: fieldError.path,
      message: fieldError.message,
    }));
  } else if (error instanceof mongoose.Error.CastError) {
    statusCode = 400;
    message = `Invalid value for "${error.path}"`;
  } else if (isDuplicateKeyError(error)) {
    statusCode = 409;
    const fields = Object.keys(error.keyValue ?? error.keyPattern ?? {});
    message =
      fields.length > 0
        ? `A record with this ${fields.join(', ')} already exists`
        : 'Duplicate value violates a unique constraint';
    if (fields.length > 0) {
      errors = fields.map((field) => ({
        field,
        message: `${field} must be unique`,
      }));
    }
  } else if (error instanceof multer.MulterError) {
    statusCode = 400;
    message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded image exceeds the maximum allowed size'
        : `File upload error: ${error.message}`;
    errors = [{ field: error.field, message: error.message, code: error.code }];
  } else if (isBodyParserSyntaxError(error)) {
    statusCode = 400;
    message = 'Invalid JSON payload';
  }

  if (statusCode >= 500) {
    console.error('[error]', error);
  }

  const body: ErrorResponseBody = {
    success: false,
    message,
  };

  if (errors !== undefined) {
    body.errors = errors;
  }

  if (!isProduction && statusCode >= 500 && error instanceof Error && error.stack) {
    body.stack = error.stack;
  }

  res.status(statusCode).json(body);
};

export default errorHandler;
