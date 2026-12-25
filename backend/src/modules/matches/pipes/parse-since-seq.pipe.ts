import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const NON_NEGATIVE_INTEGER_REGEX = /^\d+$/;

@Injectable()
export class ParseSinceSeqPipe implements PipeTransform<unknown, number> {
  transform(value: unknown): number {
    if (value === undefined) {
      return 0;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException('since must be a non-negative safe integer');
    }

    const trimmed = value.trim();
    if (!NON_NEGATIVE_INTEGER_REGEX.test(trimmed)) {
      throw new BadRequestException('since must be a non-negative safe integer');
    }

    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new BadRequestException('since must be a non-negative safe integer');
    }

    return parsed;
  }
}
