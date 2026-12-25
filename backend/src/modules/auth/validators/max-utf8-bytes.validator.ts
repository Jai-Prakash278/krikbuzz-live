import { registerDecorator, ValidationOptions } from 'class-validator';

export function MaxUtf8Bytes(maxBytes: number, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: object.constructor,
      propertyName,
      constraints: [maxBytes],
      options: {
        message: `${propertyName} must not exceed ${maxBytes} bytes`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          return typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= maxBytes;
        },
      },
    });
  };
}
