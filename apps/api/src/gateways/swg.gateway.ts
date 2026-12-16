import {
  WebSocketGateway, WebSocketServer, SubscribeMessage,
  OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit,
  MessageBody, ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnEvent } from '@nestjs/event-emitter';

import { corsOriginCallback, getCorsOrigins } from '../common/cors.util';

/** Payload carried by every `swg.*` domain event (see CoreService.emit). */
interface SwgEvent { factoryId: string | null; title?: string; message?: string; link?: string }

/**
 * Real-time feed for the plant floor.
 *
 * Rooms: `factory:<id>` (every user of a factory), `user:<id>` (personal notifications),
 * `panel:<id>` (an open e-traveler) and `station:<code>` (a station terminal).
 * Every `swg.*` domain event is pushed to its factory room as `swg:event`, so open
 * screens refresh the affected queries without polling.
 */
@WebSocketGateway({
  cors: { origin: corsOriginCallback(getCorsOrigins(process.env.CORS_ORIGINS)), credentials: true },
  namespace: '/',
})
export class SwgGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(SwgGateway.name);
  private readonly clients = new Map<string, { userId: string; factoryId: string | null }>();

  constructor(private readonly jwt: JwtService) {}

  afterInit() {
    this.logger.log('SWG360 real-time gateway ready');
  }

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth?.token as string) || client.handshake.headers.authorization?.replace('Bearer ', '');
      if (!token) return client.disconnect();
      const payload = this.jwt.verify<{ sub: string; factoryId: string | null }>(token);
      this.clients.set(client.id, { userId: payload.sub, factoryId: payload.factoryId });
      await client.join(payload.factoryId ? `factory:${payload.factoryId}` : 'factory:all');
      await client.join(`user:${payload.sub}`);
      client.emit('connected', { message: 'Connected to the SWG360 live feed', timestamp: new Date().toISOString() });
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.clients.delete(client.id);
  }

  @SubscribeMessage('subscribe:panel')
  subscribePanel(@MessageBody() data: { panelId: string }, @ConnectedSocket() client: Socket) {
    if (data?.panelId) client.join(`panel:${data.panelId}`);
    return { subscribed: data?.panelId };
  }

  @SubscribeMessage('subscribe:station')
  subscribeStation(@MessageBody() data: { code: string }, @ConnectedSocket() client: Socket) {
    if (data?.code) client.join(`station:${data.code}`);
    return { subscribed: data?.code };
  }

  /** Fan every SWG domain event out to the factory, plus the plant-wide room for group users. */
  @OnEvent('swg.**')
  onDomainEvent(payload: SwgEvent) {
    const data = { ...payload, at: new Date().toISOString() };
    if (payload?.factoryId) this.server.to(`factory:${payload.factoryId}`).emit('swg:event', data);
    this.server.to('factory:all').emit('swg:event', data);
  }

  @OnEvent('notification.created')
  onNotification(payload: { userId: string; notification: unknown }) {
    this.server.to(`user:${payload.userId}`).emit('notification', payload.notification);
  }

  @OnEvent('notification.unread-count')
  onUnreadCount(payload: { userId: string; count: number }) {
    this.server.to(`user:${payload.userId}`).emit('notification:unread-count', { count: payload.count });
  }

  getConnectedCount(): number {
    return this.clients.size;
  }
}
