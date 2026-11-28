import { describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES, withRetry } from './error';

describe('request retry policy', () => {
  it.each([ERROR_CODES.AI_RATE_LIMIT, ERROR_CODES.AUTH_REQUIRED, ERROR_CODES.AUTH_INVALID, ERROR_CODES.VALIDATION_ERROR])('does not repeat non-retryable error %s', async code => {
    const operation = vi.fn().mockRejectedValue(new AppError('not retryable', code));
    await expect(withRetry(operation, 3, 0)).rejects.toMatchObject({ code });
    expect(operation).toHaveBeenCalledOnce();
  });
  it('still retries a transient error', async () => {
    const operation = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue('done');
    await expect(withRetry(operation, 3, 0)).resolves.toBe('done');
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
