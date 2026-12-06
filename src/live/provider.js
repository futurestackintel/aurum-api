
/**
 * AURUM Live provider contract.
 *
 * Arena business logic must never depend directly on
 * Cloudflare-specific API responses.
 */

export class LiveProviderError extends Error {
  constructor(message, code = 'LIVE_PROVIDER_ERROR') {
    super(message);
    this.name = 'LiveProviderError';
    this.code = code;
  }
}

export class LiveProvider {
  async createSession() {
    throw new Error('createSession must be implemented');
  }

  async getSession() {
    throw new Error('getSession must be implemented');
  }

  async stopSession() {
    throw new Error('stopSession must be implemented');
  }

  getCapabilities() {
    return {
      browserBroadcast: false,
      browserPlayback: false,
      recording: false,
      replay: false,
    };
  }
}
