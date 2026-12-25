import { validateAdminSeedInput } from './seed-admin';

describe('validateAdminSeedInput', () => {
  it('normalizes valid admin seed input', () => {
    const result = validateAdminSeedInput({
      name: '  Match Admin  ',
      email: '  ADMIN@Krikbuzz.Live  ',
      password: 'AdminPassword123!',
    });

    expect(result.name).toBe('Match Admin');
    expect(result.email).toBe('admin@krikbuzz.live');
  });

  it('rejects blank name', () => {
    expect(() =>
      validateAdminSeedInput({
        name: '   ',
        email: 'admin@krikbuzz.live',
        password: 'AdminPassword123!',
      }),
    ).toThrow(/ADMIN_NAME/);
  });

  it('rejects invalid email', () => {
    expect(() =>
      validateAdminSeedInput({
        name: 'Admin',
        email: 'not-an-email',
        password: 'AdminPassword123!',
      }),
    ).toThrow(/ADMIN_EMAIL/);
  });

  it('rejects short password', () => {
    expect(() =>
      validateAdminSeedInput({
        name: 'Admin',
        email: 'admin@krikbuzz.live',
        password: 'short',
      }),
    ).toThrow(/at least 8 characters/);
  });

  it('rejects password exceeding 72 UTF-8 bytes', () => {
    expect(() =>
      validateAdminSeedInput({
        name: 'Admin',
        email: 'admin@krikbuzz.live',
        password: 'a'.repeat(73),
      }),
    ).toThrow(/72 bytes/);
  });
});
