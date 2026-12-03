import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsUUID,
} from 'class-validator';
import { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnalysisService } from './analysis.service';
import { ANALYSIS_TOOLS } from './analysis.tools';

class RunAnalysisDto {
  @IsIn(ANALYSIS_TOOLS.map((tool) => tool.id))
  tool!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsUUID('all', { each: true })
  documentIds!: string[];
}

@Controller('analysis')
@UseGuards(JwtAuthGuard)
export class AnalysisController {
  constructor(private readonly analysis: AnalysisService) {}

  @Get('tools')
  tools() {
    return this.analysis.list();
  }

  /** Cada resultado conserva citas textuales verificadas; los puntos sin cita se descartan. */
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  run(
    @CurrentUser() user: { userId: string },
    @Body() body: RunAnalysisDto,
    @Req() req: Request,
  ) {
    const controller = new AbortController();
    req.on('close', () => {
      if (!req.complete) controller.abort();
    });
    return this.analysis.run(
      user.userId,
      body.tool,
      body.documentIds,
      controller.signal,
    );
  }
}
