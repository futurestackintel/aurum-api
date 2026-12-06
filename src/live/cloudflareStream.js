
import {
  LiveProvider,
  LiveProviderError,
} from './provider.js';

const CLOUDFLARE_API =
  'https://api.cloudflare.com/client/v4';

export class CloudflareStreamProvider extends LiveProvider {
  constructor(env) {
    super();

    this.accountId = env.CLOUDFLARE_ACCOUNT_ID;
    this.apiToken = env.CLOUDFLARE_STREAM_API_TOKEN;

    if (!this.accountId || !this.apiToken) {
      throw new LiveProviderError(
        'Cloudflare Stream is not configured',
        'LIVE_PROVIDER_NOT_CONFIGURED'
      );
    }
  }

  async request(path, options = {}) {
    const response = await fetch(
      `${CLOUDFLARE_API}${path}`,
      {
        ...options,
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      }
    );

    let payload;

    try {
      payload = await response.json();
    } catch {
      throw new LiveProviderError(
        'Cloudflare returned an invalid response'
      );
    }

    if (!response.ok || payload.success !== true) {
      console.error(
        '[AURUM Live] Cloudflare request failed',
        {
          status: response.status,
          errors: payload.errors?.map(error => ({
            code: error.code,
            message: error.message,
          })),
        }
      );

      throw new LiveProviderError(
        'Unable to communicate with the streaming provider',
        'LIVE_PROVIDER_REQUEST_FAILED'
      );
    }

    return payload.result;
  }

  async createSession({ name, sessionId }) {
    const result = await this.request(
      `/accounts/${this.accountId}/stream/live_inputs`,
      {
        method: 'POST',
        headers: {
          'Idempotency-Key': sessionId,
        },
        body: JSON.stringify({
          enabled: true,
          meta: {
            application: 'AURUM',
            session_id: sessionId,
            name,
          },
          recording: {
            mode: 'off',
          },
        }),
      }
    );

    const publishUrl = result.webRTC?.url;
    const playbackUrl = result.webRTCPlayback?.url;

    if (!result.uid || !publishUrl || !playbackUrl) {
      throw new LiveProviderError(
        'Cloudflare did not return valid WebRTC credentials'
      );
    }

    return {
      providerInputId: result.uid,
      publishUrl,
      playbackUrl,
      recordingSupported: false,
    };
  }

  async getSession(providerInputId) {
    const result = await this.request(
      `/accounts/${this.accountId}/stream/live_inputs/${encodeURIComponent(providerInputId)}`
    );

    return {
      providerInputId: result.uid,
      publishUrl: result.webRTC?.url || null,
      playbackUrl: result.webRTCPlayback?.url || null,
      enabled: result.enabled !== false,
      status: result.status || null,
    };
  }

  async stopSession(providerInputId) {
    await this.request(
      `/accounts/${this.accountId}/stream/live_inputs/${encodeURIComponent(providerInputId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          enabled: false,
        }),
      }
    );

    return { stopped: true };
  }

  getCapabilities() {
    return {
      browserBroadcast: true,
      browserPlayback: true,
      recording: false,
      replay: false,
      protocol: 'WebRTC',
      ingest: 'WHIP',
      playback: 'WHEP',
    };
  }
}

import {
  LiveProvider,
  LiveProviderError,
} from './provider.js';

const CLOUDFLARE_API =
  'https://api.cloudflare.com/client/v4';

export class CloudflareStreamProvider extends LiveProvider {
  constructor(env) {
    super();

    this.accountId = env.CLOUDFLARE_ACCOUNT_ID;
    this.apiToken = env.CLOUDFLARE_STREAM_API_TOKEN;

    if (!this.accountId || !this.apiToken) {
      throw new LiveProviderError(
        'Cloudflare Stream is not configured',
        'LIVE_PROVIDER_NOT_CONFIGURED'
      );
    }
  }

  async request(path, options = {}) {
    const response = await fetch(
      `${CLOUDFLARE_API}${path}`,
      {
        ...options,
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      }
    );

    let payload;

    try {
      payload = await response.json();
    } catch {
      throw new LiveProviderError(
        'Cloudflare returned an invalid response'
      );
    }

    if (!response.ok || payload.success !== true) {
      console.error(
        '[AURUM Live] Cloudflare request failed',
        {
          status: response.status,
          errors: payload.errors?.map(error => ({
            code: error.code,
            message: error.message,
          })),
        }
      );

      throw new LiveProviderError(
        'Unable to communicate with the streaming provider',
        'LIVE_PROVIDER_REQUEST_FAILED'
      );
    }

    return payload.result;
  }

  async createSession({ name, sessionId }) {
    const result = await this.request(
      `/accounts/${this.accountId}/stream/live_inputs`,
      {
        method: 'POST',
        headers: {
          'Idempotency-Key': sessionId,
        },
        body: JSON.stringify({
          enabled: true,
          meta: {
            application: 'AURUM',
            session_id: sessionId,
            name,
          },
          recording: {
            mode: 'off',
          },
        }),
      }
    );

    const publishUrl = result.webRTC?.url;
    const playbackUrl = result.webRTCPlayback?.url;

    if (!result.uid || !publishUrl || !playbackUrl) {
      throw new LiveProviderError(
        'Cloudflare did not return valid WebRTC credentials'
      );
    }

    return {
      providerInputId: result.uid,
      publishUrl,
      playbackUrl,
      recordingSupported: false,
    };
  }

  async getSession(providerInputId) {
    const result = await this.request(
      `/accounts/${this.accountId}/stream/live_inputs/${encodeURIComponent(providerInputId)}`
    );

    return {
      providerInputId: result.uid,
      publishUrl: result.webRTC?.url || null,
      playbackUrl: result.webRTCPlayback?.url || null,
      enabled: result.enabled !== false,
      status: result.status || null,
    };
  }

  async stopSession(providerInputId) {
    await this.request(
      `/accounts/${this.accountId}/stream/live_inputs/${encodeURIComponent(providerInputId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          enabled: false,
        }),
      }
    );

    return { stopped: true };
  }

  getCapabilities() {
    return {
      browserBroadcast: true,
      browserPlayback: true,
      recording: false,
      replay: false,
      protocol: 'WebRTC',
      ingest: 'WHIP',
      playback: 'WHEP',
    };
  }
}
