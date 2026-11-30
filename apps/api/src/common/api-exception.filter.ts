import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { ApiError } from '@dental/shared';
import type { Response } from 'express';

const CODE_BY_STATUS: Record<number, ApiError['code']> = {
  [HttpStatus.BAD_REQUEST]: 'invalid_request',
  [HttpStatus.UNAUTHORIZED]: 'unauthorized',
  [HttpStatus.FORBIDDEN]: 'forbidden',
  [HttpStatus.NOT_FOUND]: 'not_found',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'payload_too_large',
  [HttpStatus.TOO_MANY_REQUESTS]: 'rate_limited',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'service_unavailable',
};

// Todos los errores salen como { code }. Los inesperados se registran (solo
// el stack, nunca el cuerpo de la petición, que puede traer datos clínicos) y
// responden 500 sin detalles (OWASP A10).
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    response.setHeader('Cache-Control', 'no-store');
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= 500) this.logger.error(exception.stack ?? exception.message);
      const payload = exception.getResponse();
      const body: ApiError =
        typeof payload === 'object' && payload !== null && 'code' in payload
          ? (payload as ApiError)
          : { code: CODE_BY_STATUS[status] ?? (status >= 500 ? 'internal_error' : 'invalid_request') };
      response.status(status).json(body);
      return;
    }
    // Errores del parser de cuerpo de Express (JSON mal formado, cuerpo grande).
    const status = (exception as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      response.status(status).json({ code: CODE_BY_STATUS[status] ?? 'invalid_request' } satisfies ApiError);
      return;
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ code: 'internal_error' } satisfies ApiError);
  }
}
