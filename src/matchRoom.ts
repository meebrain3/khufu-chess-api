import { DurableObject } from 'cloudflare:workers';
import {
  MoveOutcome,
  PlayerSlot,
  RoomState,
  applyClientMove,
  createRoom,
  joinRoom,
  offerDraw,
  publicView,
  resign,
  respondToDraw,
  resetRoom,
  roomFromJson,
  sideOf,
} from './roomLogic';

interface Env {
  MATCH_ROOM: DurableObjectNamespace;
  ENVIRONMENT: string;
}

interface SocketMeta {
  sub: string;
  name: string | null;
}

/**
 * One Durable Object per match room: authoritative chess state, a WebSocket
 * per player, and the move clock. Every move is validated here with the same
 * engine the app runs, so a modified client cannot cheat.
 */
export class MatchRoom extends DurableObject<Env> {
  private room: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = roomFromJson(await ctx.storage.get('room'));
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.endsWith('/state')) {
      return Response.json({ room: this.room ? publicView(this.room) : null });
    }

    if (url.pathname.endsWith('/init') && request.method === 'POST') {
      const body = (await request.json()) as { code: string; matchId: string; white: PlayerSlot };
      if (!this.room) {
        this.room = createRoom(body.code, body.matchId, body.white);
        await this.persist();
      }
      return Response.json({ room: publicView(this.room) });
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }

    const sub = url.searchParams.get('sub') ?? '';
    const name = url.searchParams.get('name');
    if (!sub) return new Response('missing player', { status: 401 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ sub, name } satisfies SocketMeta);

    this.joinAndBroadcast({ sub, name });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const meta = (ws.deserializeAttachment() ?? null) as SocketMeta | null;
    if (!meta || !this.room) {
      ws.send(JSON.stringify({ type: 'error', message: 'الغرفة مش جاهزة' }));
      return;
    }

    let payload: any;
    try {
      payload = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'رسالة غير مفهومة' }));
      return;
    }

    // قناة الرسائل المشفّرة: السيرفر ناقل أعمى — بيوصّل الحمولة زي ما هي
    // للخصم ومش بيفكها ولا بيخزّنها. المفتاح عند اللاعبين بس.
    if (payload?.type === 'chat') {
      const data = typeof payload.data === 'string' ? payload.data : '';
      if (!data || data.length > 16384) {
        ws.send(JSON.stringify({ type: 'error', message: 'رسالة مشفّرة غير صالحة' }));
        return;
      }
      const out = JSON.stringify({ type: 'chat', from: meta.sub, data });
      for (const socket of this.ctx.getWebSockets()) {
        const other = (socket.deserializeAttachment() ?? null) as SocketMeta | null;
        if (!other || other.sub === meta.sub) continue;
        try {
          socket.send(out);
        } catch {
          // socket already closed
        }
      }
      return;
    }

    const result = this.handle(meta.sub, payload);
    if (!result.ok) {
      ws.send(JSON.stringify({ type: 'error', message: result.error ?? 'مشكلة', clientMoveId: payload?.clientMoveId }));
      return;
    }
    this.room = result.room;
    await this.persist();
    this.broadcast();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close(1000, 'closed');
  }

  private handle(sub: string, payload: any): MoveOutcome {
    const room = this.room!;
    switch (payload?.type) {
      case 'move':
        return applyClientMove(room, sub, {
          from: Number(payload.from),
          to: Number(payload.to),
          promotion: payload.promotion,
        });
      case 'resign':
        return resign(room, sub);
      case 'draw-offer':
        return offerDraw(room, sub);
      case 'draw-answer':
        return respondToDraw(room, sub, Boolean(payload.accept));
      case 'rematch':
        return resetRoom(room, sub);
      default:
        return { ok: false, error: 'نوع رسالة غير معروف', room };
    }
  }

  private joinAndBroadcast(player: PlayerSlot) {
    if (!this.room) return;
    const joined = joinRoom(this.room, player);
    if (joined.ok) {
      this.room = joined.room;
      this.ctx.storage.put('room', this.room).catch(() => undefined);
    }
    this.broadcast();
  }

  private broadcast() {
    if (!this.room) return;
    const message = JSON.stringify({ type: 'state', room: publicView(this.room) });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // socket already closed
      }
    }
  }

  private async persist(): Promise<void> {
    if (this.room) await this.ctx.storage.put('room', this.room);
  }
}

export function colorForRoom(room: RoomState, sub: string) {
  return sideOf(room, sub);
}
