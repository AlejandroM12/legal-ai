import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

class WorkspaceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

type Authed = { userId: string };

/** Expedientes: agrupan documentos y conversaciones de un mismo asunto. */
@Controller('workspaces')
@UseGuards(JwtAuthGuard)
export class WorkspacesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: Authed) {
    const workspaces = await this.prisma.workspace.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { documents: true, conversations: true } } },
    });
    return workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      createdAt: workspace.createdAt.toISOString(),
      documentCount: workspace._count.documents,
      conversationCount: workspace._count.conversations,
    }));
  }

  @Post()
  async create(@CurrentUser() user: Authed, @Body() body: WorkspaceDto) {
    const workspace = await this.prisma.workspace.create({
      data: { userId: user.userId, name: body.name.trim() },
    });
    return {
      id: workspace.id,
      name: workspace.name,
      createdAt: workspace.createdAt.toISOString(),
      documentCount: 0,
      conversationCount: 0,
    };
  }

  @Patch(':id')
  async rename(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WorkspaceDto,
  ) {
    await this.require(user.userId, id);
    const workspace = await this.prisma.workspace.update({
      where: { id },
      data: { name: body.name.trim() },
    });
    return { id: workspace.id, name: workspace.name };
  }

  /** Los documentos no se borran: vuelven a "sin expediente". Las conversaciones sí. */
  @Delete(':id')
  async remove(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.require(user.userId, id);
    await this.prisma.workspace.delete({ where: { id } });
    return { ok: true };
  }

  private async require(userId: string, id: string) {
    const workspace = await this.prisma.workspace.findFirst({
      where: { id, userId },
    });
    if (!workspace) throw new NotFoundException('Expediente no encontrado');
  }
}
