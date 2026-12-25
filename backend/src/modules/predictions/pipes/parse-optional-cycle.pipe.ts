import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const POSITIVE_INT_REGEX = /^\d+$/;

@Injectable()
export class ParseOptionalCyclePipe implements PipeTransform<unknown, number | undefined> {
  transform(value: unknown): number | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException('cycleNumber must be a positive safe integer');
    }

    const trimmed = value.trim();
    if (!POSITIVE_INT_REGEX.test(trimmed)) {
      throw new BadRequestException('cycleNumber must be a positive safe integer');
    }

    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new BadRequestException('cycleNumber must be a positive safe integer');
    }

    return parsed;
  }
}
