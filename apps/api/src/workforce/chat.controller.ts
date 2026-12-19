import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import {
  createDirectChatSchema,
  createGroupChatSchema,
  editChatMessageSchema,
  forwardChatMessageSchema,
  manageGroupMembersSchema,
  pinChatMessageSchema,
  reactChatMessageSchema,
  sendChatMessageSchema,
  updateGroupChatSchema,
} from '@tekzow/shared';
import type { Request, Response } from 'express';
import * as fs from 'fs';
import { AuthenticatedRequest, JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ChatService } from './chat.service';

const MAX_BINARY_BODY_BYTES = 25 * 1024 * 1024;

function readRawRequestBuffer(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new PayloadTooLargeException('File exceeds maximum upload size of 25 MB'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks));
      }
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('directory')
  getDirectory(@Req() req: AuthenticatedRequest) {
    return this.chat.getDirectory(req.user);
  }

  @Get('unread-summary')
  getUnreadSummary(@Req() req: AuthenticatedRequest) {
    return this.chat.getUnreadSummary(req.user);
  }

  @Get('rooms')
  listRooms(@Req() req: AuthenticatedRequest) {
    return this.chat.listRooms(req.user);
  }

  @Post('rooms/direct')
  getOrCreateDirectRoom(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createDirectChatSchema)) body: any,
  ) {
    return this.chat.getOrCreateDirectRoom(req.user, body);
  }

  @Post('rooms/group')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  createGroupRoom(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createGroupChatSchema)) body: any,
  ) {
    return this.chat.createGroupRoom(req.user, body);
  }

  @Patch('rooms/:id')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  updateGroupRoom(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateGroupChatSchema)) body: any,
  ) {
    return this.chat.updateGroupRoom(req.user, id, body);
  }

  @Post('rooms/:id/members')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  manageGroupMembers(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(manageGroupMembersSchema)) body: any,
  ) {
    return this.chat.manageGroupMembers(req.user, id, body);
  }

  @Get('rooms/:id/messages')
  getMessages(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
    @Query('q') query?: string,
  ) {
    return this.chat.getMessages(req.user, id, {
      limit: limit ? Number(limit) : undefined,
      before: before || undefined,
      query: query || undefined,
    });
  }

  @Post('rooms/:id/messages')
  sendMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendChatMessageSchema)) body: any,
  ) {
    return this.chat.sendMessage(req.user, id, body);
  }

  @Post('rooms/:id/read')
  markRead(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.markRoomRead(req.user, id);
  }

  @Get('rooms/:id/media')
  getRoomMedia(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.getRoomMedia(req.user, id);
  }

  @Get('search')
  search(@Req() req: AuthenticatedRequest, @Query('q') q?: string) {
    return this.chat.searchConversations(req.user, q ?? '');
  }

  @Patch('messages/:id')
  editMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(editChatMessageSchema)) body: { body: string },
  ) {
    return this.chat.editMessage(req.user, id, body.body);
  }

  @Delete('messages/:id')
  deleteMessage(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.deleteMessage(req.user, id);
  }

  @Post('messages/:id/react')
  toggleReaction(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reactChatMessageSchema)) body: { emoji: string },
  ) {
    return this.chat.toggleReaction(req.user, id, body.emoji);
  }

  @Post('messages/:id/pin')
  @Roles(UserRole.ADMIN, UserRole.HR_MANAGER, UserRole.TEAM_MANAGER)
  pinMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(pinChatMessageSchema)) body: { pinned: boolean },
  ) {
    return this.chat.pinMessage(req.user, id, body.pinned);
  }

  @Post('messages/:id/forward')
  forwardMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(forwardChatMessageSchema)) body: { targetRoomIds: string[] },
  ) {
    return this.chat.forwardMessage(req.user, id, body.targetRoomIds);
  }

  @Post('attachments/upload')
  async uploadAttachment(
    @Req() req: AuthenticatedRequest,
    @Query('fileName') fileNameQuery?: string,
    @Query('mimeType') mimeTypeQuery?: string,
    @Query('kind') kindQuery?: string,
    @Query('durationSeconds') durationQuery?: string,
  ) {
    const rawNameHeader = req.headers['x-file-name'];
    const rawMimeHeader = req.headers['x-file-mime'];
    const rawDurHeader = req.headers['x-duration-seconds'];

    let decodedNameHeader: string | undefined;
    if (typeof rawNameHeader === 'string') {
      try {
        decodedNameHeader = decodeURIComponent(rawNameHeader);
      } catch {
        decodedNameHeader = rawNameHeader;
      }
    }

    const fileName =
      decodedNameHeader ??
      fileNameQuery ??
      'attachment.bin';
    const mimeType =
      (typeof rawMimeHeader === 'string' ? rawMimeHeader : undefined) ??
      mimeTypeQuery ??
      req.headers['content-type'] ??
      'application/octet-stream';
    const durationRaw =
      (typeof rawDurHeader === 'string' ? rawDurHeader : undefined) ?? durationQuery;
    const durationSeconds = durationRaw ? Number(durationRaw) : null;

    let buffer: Buffer;
    if (Buffer.isBuffer((req as any).body)) {
      buffer = (req as any).body;
    } else if (
      typeof (req as any).body === 'object' &&
      (req as any).body !== null &&
      typeof (req as any).body.dataBase64 === 'string'
    ) {
      // Optional JSON base64 upload fallback
      buffer = Buffer.from((req as any).body.dataBase64, 'base64');
    } else if (req.readable) {
      buffer = await readRawRequestBuffer(req, MAX_BINARY_BODY_BYTES);
    } else {
      throw new BadRequestException('No file payload received');
    }

    return this.chat.uploadAttachment({
      user: req.user,
      buffer,
      fileName,
      mimeType,
      kindHint: kindQuery,
      durationSeconds,
    });
  }

  @Get('attachments/:id/file')
  async serveAttachment(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('download') download?: string,
  ) {
    const { attachment, absPath } = await this.chat.getAuthorizedAttachment(req.user, id);
    const stat = await fs.promises.stat(absPath);
    const totalSize = stat.size;
    const forceDownload = download === '1' || download === 'true' || attachment.kind === 'DOCUMENT';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${encodeURIComponent(attachment.originalName)}"`,
    );

    const rangeHeader = req.headers.range;
    if (rangeHeader && !forceDownload) {
      const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
        if (start >= totalSize || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(absPath, { start, end }).pipe(res);
        return;
      }
    }

    res.setHeader('Content-Length', String(totalSize));
    fs.createReadStream(absPath).pipe(res);
  }
}
