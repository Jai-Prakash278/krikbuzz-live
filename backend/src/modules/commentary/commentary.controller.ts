import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { Ball, CommentarySource, CommentaryStatus } from '../matches/entities/ball.entity';
import { Match } from '../matches/entities/match.entity';
import { ParseSinceSeqPipe } from '../matches/pipes/parse-since-seq.pipe';

export interface CommentaryItemDto {
  seq: number;
  cycleNumber: number;
  commentary: string;
  source: CommentarySource;
  status: CommentaryStatus;
  updatedAt: string | null;
}

@ApiTags('Matches')
@Controller('matches/:id/commentary')
export class CommentaryController {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Ball)
    private readonly ballRepository: Repository<Ball>,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Fetch persisted commentary updates for reconnect recovery (supporting endpoint)',
  })
  @ApiParam({ name: 'id', example: 'demo' })
  @ApiQuery({ name: 'since', required: false, example: 0 })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiOkResponse({ description: 'Persisted commentary records ordered by seq ASC' })
  @ApiNotFoundResponse({ description: 'Match not found' })
  async getCommentary(
    @Param('id') matchId: string,
    @Query('since') rawSince?: string,
    @Query('limit') rawLimit?: string,
  ): Promise<{ matchId: string; commentary: CommentaryItemDto[] }> {
    const exists = await this.matchRepository.exists({ where: { id: matchId } });
    if (!exists) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const since = new ParseSinceSeqPipe().transform(rawSince);
    const parsedLimit = rawLimit ? Number(rawLimit) : 50;
    const limit =
      Number.isInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 100
        ? parsedLimit
        : 50;

    const balls = await this.ballRepository.find({
      where: {
        matchId,
        seq: MoreThan(since),
      },
      select: {
        seq: true,
        cycleNumber: true,
        commentary: true,
        commentarySource: true,
        commentaryStatus: true,
        commentaryUpdatedAt: true,
      },
      order: { seq: 'ASC' },
      take: limit,
    });

    return {
      matchId,
      commentary: balls.map((b) => ({
        seq: Number(b.seq),
        cycleNumber: Number(b.cycleNumber),
        commentary: b.commentary,
        source: b.commentarySource,
        status: b.commentaryStatus,
        updatedAt: b.commentaryUpdatedAt ? b.commentaryUpdatedAt.toISOString() : null,
      })),
    };
  }
}
