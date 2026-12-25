import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../users/enums/user-role.enum';
import { RolesGuard } from './roles.guard';

function createContext(user?: { role: UserRole }): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows access when no roles metadata is defined', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(undefined);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('throws UnauthorizedException when user is missing', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce([UserRole.ADMIN]);
    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      UnauthorizedException,
    );
  });

  it('throws ForbiddenException when user lacks required role', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce([UserRole.ADMIN]);
    expect(() => guard.canActivate(createContext({ role: UserRole.FAN }))).toThrow(
      ForbiddenException,
    );
  });

  it('allows access when user has the required role', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce([UserRole.ADMIN]);
    expect(guard.canActivate(createContext({ role: UserRole.ADMIN }))).toBe(true);
  });
});
