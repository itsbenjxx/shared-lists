import { ApiError } from '../types';

/** Transient HTTP outcomes: the same request may succeed later, so never count it against an op. */
export function isTransientStatus(status: number | undefined): boolean {
  return status === 0 || status === 401 || status === 408 || status === 429 || (status ?? 0) >= 500;
}

/** Error messages are fixed codes: never forward server text that could echo user input. */
export function toApiError(error: { name?: string; code?: string; status?: number }): ApiError {
  if (error.name === 'AuthRetryableFetchError' || isTransientStatus(error.status)) {
    return new ApiError('network');
  }
  if (error.code === 'invalid_credentials') return new ApiError('invalid_credentials');
  return new ApiError('unknown');
}
