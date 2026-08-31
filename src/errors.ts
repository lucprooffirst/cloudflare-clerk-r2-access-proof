export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly publicMessage: string,
    readonly responseHeaders: HeadersInit = {},
  ) {
    super(publicMessage);
    this.name = 'AppError';
  }

  static badRequest(code: string, message: string): AppError {
    return new AppError(400, code, message);
  }

  static unauthorized(): AppError {
    return new AppError(401, 'authentication_required', 'Authentication required.', {
      'WWW-Authenticate': 'Bearer',
    });
  }

  static forbidden(): AppError {
    return new AppError(403, 'access_denied', 'Access denied.');
  }

  static notFound(): AppError {
    return new AppError(404, 'document_not_found', 'Document not found.');
  }

  static configuration(): AppError {
    return new AppError(500, 'server_configuration_error', 'The service is not configured.');
  }
}
