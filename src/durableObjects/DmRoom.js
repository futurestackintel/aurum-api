export class DmRoom {
export class DmRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = [];
  }

  getOnlineUserIds() {
    return [
      ...new Set(
        this.sessions
          .map(session => session.userId)
          .filter(Boolean)
      )
    ];
  }

  broadcast(payload, exclude = null) {
    const message = JSON.stringify(payload);

    for (const session of this.sessions) {
      if (session.socket === exclude) continue;

      try {
        session.socket.send(message);
      } catch (error) {
        // Disconnected sessions are removed by close/error handlers.
      }
    }
  }

  broadcastPresence() {
    this.broadcast({
      type: 'presence',
      onlineUserIds: this.getOnlineUserIds()
    });
  }

  removeSession(socket) {
    const session = this.sessions.find(
      item => item.socket === socket
    );

    if (!session) return;

    this.sessions = this.sessions.filter(
      item => item.socket !== socket
    );

    if (session.typing) {
      const anotherTypingSession = this.sessions.some(
        item =>
          item.userId === session.userId &&
          item.typing
      );

      if (!anotherTypingSession) {
        this.broadcast({
          type: 'typing',
          userId: session.userId,
          isTyping: false
        });
      }
    }

    this.broadcastPresence();
  }

  async fetch(request) {
    const url = new URL(request.url);

    // Internal message and reaction broadcasts.
    if (url.pathname === '/broadcast') {
      const message = await request.text();

      for (const session of this.sessions) {
        try {
          session.socket.send(message);
        } catch (error) {
          // Dead sessions are cleaned up separately.
        }
      }

      return new Response('ok', { status: 200 });
    }

    const upgradeHeader = request.headers.get('Upgrade');

    if (
      !upgradeHeader ||
      upgradeHeader.toLowerCase() !== 'websocket'
    ) {
      return new Response('Expected websocket', {
        status: 400
      });
    }

    const userId = request.headers.get(
      'X-Aurum-DM-User-Id'
    );

    if (!userId) {
      return new Response(
        'Authenticated DM identity required',
        { status: 401 }
      );
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    server.accept();

    this.sessions.push({
      socket: server,
      userId,
      typing: false
    });

    this.broadcastPresence();

    server.addEventListener('message', event => {
      let payload;

      try {
        payload = JSON.parse(event.data);
      } catch (error) {
        return;
      }

      // The only client-originated event currently accepted is typing.
      if (payload.type !== 'typing') return;

      const session = this.sessions.find(
        item => item.socket === server
      );

      if (!session) return;

      const isTyping = payload.isTyping === true;

      if (session.typing === isTyping) return;

      session.typing = isTyping;

      // Multiple tabs should not produce false typing-off events.
      const anotherTypingSession = this.sessions.some(
        item =>
          item !== session &&
          item.userId === session.userId &&
          item.typing
      );

      if (!isTyping && anotherTypingSession) return;

      this.broadcast({
        type: 'typing',
        userId: session.userId,
        isTyping
      }, server);
    });

    server.addEventListener('close', () => {
      this.removeSession(server);
    });

    server.addEventListener('error', () => {
      this.removeSession(server);
    });

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }
			}
