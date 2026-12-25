import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const isProduction = process.env.NODE_ENV === 'production';

    let statusCode: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'Internal server error';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        error = exception.name.replace(/Exception$/, '');
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const res = exceptionResponse as Record<string, unknown>;
        if (typeof res.error === 'string') {
          error = res.error;
        }
        if (typeof res.message === 'string' || Array.isArray(res.message)) {
          message = res.message as string | string[];
        } else {
          message = exception.message;
        }
      }

      if (statusCode >= 500) {
        this.logger.error(
          `${request.method} ${request.url} -> ${statusCode}`,
          exception.stack,
        );
        if (isProduction && statusCode !== Number(HttpStatus.SERVICE_UNAVAILABLE)) {
          message = 'Internal server error';
        }
      } else {
        this.logger.warn(
          `${request.method} ${request.url} -> ${statusCode}: ${Array.isArray(message) ? message.join(', ') : message}`,
        );
      }
    } else {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(
        `Unhandled exception on ${request.method} ${request.url}`,
        err.stack,
      );
      if (!isProduction) {
        message = err.message || 'Internal server error';
      }
    }

    const body: ErrorResponseBody = {
      statusCode,
      error,
      message,
      path: request.originalUrl ?? request.url,
      timestamp: new Date().toISOString(),
    };

    response.status(statusCode).json(body);
  }
}
