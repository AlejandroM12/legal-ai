import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateDocumentDto, UploadDocumentDto } from './documents.dto';
import { DocumentsService } from './documents.service';
import { PdfUpload } from './validate-upload';

type Authed = { userId: string };

@Controller('documents')
@UseGuards(JwtAuthGuard)
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file'))
  create(
    @CurrentUser() user: Authed,
    @UploadedFile() file: PdfUpload,
    @Body() body: UploadDocumentDto,
  ) {
    return this.documents.create(user.userId, file, body.workspaceId);
  }

  @Get()
  list(
    @CurrentUser() user: Authed,
    @Query('query') query?: string,
    @Query('status') status?: string,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.documents.list(user.userId, { query, status, workspaceId });
  }

  @Post('reindex-stale')
  reindexStale(@CurrentUser() user: Authed, @Query('all') all?: string) {
    return this.documents.reindexStale(user.userId, all === 'true');
  }

  @Post(':id/reprocess')
  reprocess(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.documents.reprocess(user.userId, id);
  }

  @Get(':id')
  get(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.get(user.userId, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateDocumentDto,
  ) {
    return this.documents.update(user.userId, id, body);
  }

  @Get(':id/file')
  @Header('Content-Type', 'application/pdf')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "sandbox; default-src 'none'")
  @Header('Cache-Control', 'private, no-store')
  async file(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { stream } = await this.documents.file(user.userId, id);
    return new StreamableFile(stream);
  }

  @Get(':id/pages')
  pages(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.pages(user.userId, id);
  }

  @Get(':id/pages/:page')
  page(
    @CurrentUser() user: Authed,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('page', ParseIntPipe) page: number,
  ) {
    return this.documents.page(user.userId, id, page);
  }

  @Get(':id/chunks')
  chunks(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.chunks(user.userId, id);
  }

  @Delete(':id')
  remove(@CurrentUser() user: Authed, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.remove(user.userId, id);
  }
}
