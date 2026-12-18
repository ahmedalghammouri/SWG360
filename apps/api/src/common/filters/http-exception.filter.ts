import {
  ExceptionFilter, Catch, ArgumentsHost, HttpException,
  HttpStatus, Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { randomUUID } from 'crypto';

interface ErrorResponse {
  statusCode: number;
  timestamp: string;
  path: string;
  method: string;
  requestId: string;
  error: string;
  message: string | string[];
  problems?: string[];
  /** The sentence with numbered blanks and their values, for the screen to translate (common/say.ts). */
  i18n?: unknown;
  i18nProblems?: unknown[];
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    const message =
      typeof exceptionResponse === 'object' && exceptionResponse !== null
        ? (exceptionResponse as Record<string, unknown>).message ?? 'Internal server error'
        : exception instanceof Error
          ? exception.message
          : 'Internal server error';

    const errorBody: ErrorResponse = {
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      requestId: (request.headers['x-request-id'] as string) || randomUUID(),
      error: exception instanceof HttpException ? exception.name : 'InternalServerError',
      message: message as string | string[],
    };
    // Workflow refusals carry the list of reasons, so the screen can show all of them at once.
    if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const extra = exceptionResponse as Record<string, unknown>;
      if (Array.isArray(extra.problems)) errorBody.problems = extra.problems as string[];
      if (extra.i18n && typeof extra.i18n === 'object') errorBody.i18n = extra.i18n;
      if (Array.isArray(extra.i18nProblems)) errorBody.i18nProblems = extra.i18nProblems;
    }

    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} - ${JSON.stringify(errorBody)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else {
      this.logger.warn(`${request.method} ${request.url} → ${status}`);
    }

    response.status(status).json(errorBody);
  }
}
