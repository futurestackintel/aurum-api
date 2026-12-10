const CLOUDFLARE_SFU_API =
  'https://rtc.live.cloudflare.com/v1';

export class CloudflareRealtimeSfu {
  constructor(env) {
    this.appId = env.REALTIME_SFU_APP_ID?.trim();
    this.bearerToken =
      env.REALTIME_SFU_BEARER_TOKEN?.trim();

    if (!this.appId || !this.bearerToken) {
      throw new Error(
        'Cloudflare Realtime SFU is not configured'
      );
    }

    this.baseUrl =
      `${CLOUDFLARE_SFU_API}/apps/` +
      encodeURIComponent(this.appId);
  }

  async request(path, method = 'POST', body = undefined) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      10000
    );

    let response;

    try {
      response = await fetch(
        `${this.baseUrl}${path}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${this.bearerToken}`,
            'Content-Type': 'application/json',
          },
          body: body === undefined
            ? undefined
            : JSON.stringify(body),
          signal: controller.signal,
        }
      );
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(
          'Cloudflare Realtime SFU request timed out'
        );
      }

      throw new Error(
        'Cloudflare Realtime SFU is unreachable'
      );
    } finally {
      clearTimeout(timeout);
    }

    let payload;

    try {
      payload = await response.json();
    } catch {
      throw new Error(
        'Cloudflare Realtime SFU returned an invalid response'
      );
    }

    if (
      !response.ok ||
      payload?.errorCode ||
      payload?.errorDescription
    ) {
      console.error(
        '[AURUM Live SFU] Provider request failed',
        {
          status: response.status,
          errorCode: payload?.errorCode || null,
        }
      );

      throw new Error(
        'Cloudflare Realtime SFU rejected the request'
      );
    }

    return payload;
  }

  async createSession() {
    const result = await this.request(
      '/sessions/new'
    );

    if (
      typeof result.sessionId !== 'string' ||
      !result.sessionId
    ) {
      throw new Error(
        'Cloudflare did not return a valid SFU session ID'
      );
    }

    return {
      sessionId: result.sessionId,
    };
  }

  async addTracks(sessionId, body) {
    if (
      typeof sessionId !== 'string' ||
      !sessionId
    ) {
      throw new Error('A valid SFU session ID is required');
    }

    return this.request(
      `/sessions/${encodeURIComponent(sessionId)}/tracks/new`,
      'POST',
      body
    );
  }

  async renegotiate(sessionId, sessionDescription) {
    if (
      !sessionDescription ||
      sessionDescription.type !== 'answer' ||
      typeof sessionDescription.sdp !== 'string'
    ) {
      throw new Error(
        'A valid WebRTC answer is required'
      );
    }

    return this.request(
      `/sessions/${encodeURIComponent(sessionId)}/renegotiate`,
      'PUT',
      { sessionDescription }
    );
  }

	  async getSession(sessionId) {
    if (
      typeof sessionId !== 'string' ||
      !sessionId
    ) {
      throw new Error('A valid SFU session ID is required');
    }

    return this.request(
      `/sessions/${encodeURIComponent(sessionId)}`,
      'GET'
    );
		}

  async closeTracks(sessionId, mids = []) {
    if (!Array.isArray(mids) || mids.length === 0) {
      return { tracks: [] };
    }

    return this.request(
      `/sessions/${encodeURIComponent(sessionId)}/tracks/close`,
      'PUT',
      {
        force: true,
        tracks: mids.map(mid => ({ mid })),
      }
    );
  }

  getCapabilities() {
    return {
      provider: 'cloudflare_realtime_sfu',
      multiParticipant: true,
      participantPublishing: true,
      participantSubscriptions: true,
      recording: false,
      protocol: 'WebRTC',
    };
  }
}
