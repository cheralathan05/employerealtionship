import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { EmployeeStatus, UserRole } from '@prisma/client';
import { WS_EVENTS } from '@tekzow/shared';
import { Server, Socket } from 'socket.io';
import { JwtAccessPayload } from '../auth/auth.guards';
import { PrismaService } from '../prisma/prisma.service';

@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: true,
    credentials: true,
  },
})
@Injectable()
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  private connectedClients = 0;
  private readonly userSockets = new Map<string, Set<string>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = this.extractToken(client);
      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: process.env.JWT_ACCESS_SECRET,
      });

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { employee: true },
      });

      if (!user || !user.isActive) {
        client.disconnect(true);
        return;
      }

      if (
        user.role === UserRole.EMPLOYEE &&
        (!user.employee || user.employee.status !== EmployeeStatus.ACTIVE)
      ) {
        client.disconnect(true);
        return;
      }

      client.data.userId = user.id;
      client.data.fullName = user.fullName;
      client.data.organizationId = user.organizationId;
      client.data.role = user.role;
      client.data.employeeId = user.employeeId;

      if (user.organizationId) {
        await client.join(`org:${user.organizationId}:all`);
      }
      await client.join(`user:${user.id}`);
      if (user.role === UserRole.ADMIN) {
        await client.join(`org:${user.organizationId}:admins`);
      } else if (user.employeeId) {
        await client.join(`emp:${user.employeeId}`);
      }

      // Auto-join user's authorized chat rooms so real-time messages arrive immediately
      const memberships = await this.prisma.chatParticipant.findMany({
        where: { userId: user.id },
        select: { roomId: true },
      });
      for (const m of memberships) {
        await client.join(`chat:${m.roomId}`);
      }

      const set = this.userSockets.get(user.id) ?? new Set<string>();
      const wasOffline = set.size === 0;
      set.add(client.id);
      this.userSockets.set(user.id, set);

      this.connectedClients += 1;

      if (wasOffline && user.organizationId) {
        const now = new Date().toISOString();
        this.emitToOrg(user.organizationId, WS_EVENTS.CHAT_PRESENCE, {
          userId: user.id,
          isOnline: true,
          lastSeenAt: now,
        });
      }
    } catch {
      this.logger.warn(`Rejected unauthorized WebSocket connection: ${client.id}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const userId = client.data?.userId as string | undefined;
    const organizationId = client.data?.organizationId as string | undefined;
    if (userId) {
      this.connectedClients = Math.max(0, this.connectedClients - 1);
      const set = this.userSockets.get(userId);
      if (set) {
        set.delete(client.id);
        if (set.size === 0) {
          this.userSockets.delete(userId);
          const now = new Date();
          this.prisma.user
            .update({ where: { id: userId }, data: { lastSeenAt: now } })
            .catch(() => {});
          if (organizationId) {
            this.emitToOrg(organizationId, WS_EVENTS.CHAT_PRESENCE, {
              userId,
              isOnline: false,
              lastSeenAt: now.toISOString(),
            });
          }
        }
      }
    }
  }

  @SubscribeMessage('chat.join')
  async handleJoinChatRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId?: string },
  ) {
    const userId = client.data?.userId as string | undefined;
    const organizationId = client.data?.organizationId as string | undefined;
    if (!userId || !organizationId || !payload?.roomId) {
      return { ok: false };
    }
    const participant = await this.prisma.chatParticipant.findFirst({
      where: {
        roomId: payload.roomId,
        userId,
        room: { organizationId },
      },
    });
    if (!participant) {
      return { ok: false };
    }
    await client.join(`chat:${payload.roomId}`);
    return { ok: true };
  }

  @SubscribeMessage('chat.leave')
  async handleLeaveChatRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId?: string },
  ) {
    if (payload?.roomId) {
      await client.leave(`chat:${payload.roomId}`);
    }
    return { ok: true };
  }

  @SubscribeMessage('chat.typing')
  async handleChatTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId?: string; isTyping?: boolean },
  ) {
    const userId = client.data?.userId as string | undefined;
    const fullName = (client.data?.fullName as string | undefined) ?? 'Someone';
    if (!userId || !payload?.roomId) return { ok: false };

    const participant = await this.prisma.chatParticipant.findFirst({
      where: { roomId: payload.roomId, userId },
    });
    if (!participant) return { ok: false };

    client.to(`chat:${payload.roomId}`).emit(WS_EVENTS.CHAT_TYPING, {
      roomId: payload.roomId,
      userId,
      fullName,
      isTyping: Boolean(payload.isTyping),
    });
    return { ok: true };
  }

  getConnectedClientCount(): number {
    return this.connectedClients;
  }

  isUserOnline(userId: string): boolean {
    return (this.userSockets.get(userId)?.size ?? 0) > 0;
  }

  getOnlineUserIds(): string[] {
    return Array.from(this.userSockets.keys());
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  emitToUsers(userIds: string[], event: string, payload: unknown) {
    for (const uid of userIds) {
      this.server?.to(`user:${uid}`).emit(event, payload);
    }
  }

  emitToChatRoom(roomId: string, event: string, payload: unknown) {
    this.server?.to(`chat:${roomId}`).emit(event, payload);
  }

  emitToAdmins(organizationId: string, event: string, payload: unknown) {
    this.server?.to(`org:${organizationId}:admins`).emit(event, payload);
  }

  emitToOrg(organizationId: string, event: string, payload: unknown) {
    this.server?.to(`org:${organizationId}:all`).emit(event, payload);
  }

  emitToEmployee(employeeId: string, event: string, payload: unknown) {
    this.server?.to(`emp:${employeeId}`).emit(event, payload);
  }

  emitEmployeeAndAdmins(
    organizationId: string,
    employeeId: string,
    event: string,
    payload: unknown,
  ) {
    this.emitToAdmins(organizationId, event, payload);
    this.emitToEmployee(employeeId, event, payload);
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.trim();
    }

    const headerAuth = client.handshake.headers.authorization;
    if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
      return headerAuth.slice(7).trim();
    }

    const cookieHeader = client.handshake.headers.cookie;
    if (typeof cookieHeader === 'string') {
      const match = cookieHeader
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith('tekzow_access='));
      if (match) {
        return decodeURIComponent(match.slice('tekzow_access='.length));
      }
    }
    return null;
  }
}
