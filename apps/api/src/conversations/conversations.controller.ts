import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateConversationDto,
  RenameConversationDto,
  SendMessageDto,
} from './conversations.dto';
import { ConversationsService, StreamEvent } from './conversations.service';

type Authed = { userId: string };

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(
    @CurrentUser() user: Authed,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.conversations.list(user.userId, workspaceId);
  }

  @Post()
  create(@CurrentUser() user: Authed, @Body() body: CreateConversationDto) {
    return this.conversations.create(user.userId, body);
  }

  @Get(':id')
  get(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.get(user.userId, id);
  }

  @Patch(':id')
  rename(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RenameConversationDto,
  ) {
    return this.conversations.rename(user.userId, id, body.title);
  }

  @Delete(':id')
  remove(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.remove(user.userId, id);
  }

  /**
   * Respuesta en streaming, un JSON por línea (NDJSON). Cerrar la conexión
   * cancela la generación en Ollama.
   */
  @Post(':id/messages')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async send(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SendMessageDto,
    @Res() res: Response,
  ) {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    res.status(200);
    res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();
    const emit = (event: StreamEvent) => {
      if (!res.writableEnded && !controller.signal.aborted) {
        res.write(`${JSON.stringify(event)}\n`);
      }
    };
    try {
      await this.conversations.send(
        user.userId,
        id,
        body,
        emit,
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        const detail = (error as { response?: { message?: unknown } }).response
          ?.message;
        emit({
          type: 'error',
          message:
            typeof detail === 'string' ? detail : (error as Error).message,
        });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  }
}
