import { createParamDecorator, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../../common/http.ts';
import { AuthService, type PanelUser } from './auth.service.ts';

type SessionRequest = Request & { panelUser?: PanelUser };

export function cookieToken(request: Request) {
  return /(?:^|;\s*)session=([\w-]{43})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
}

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  return context.switchToHttp().getRequest<SessionRequest>().panelUser;
});

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const user = await this.auth.getUser(cookieToken(request));
    if (!user) throw new ApiError(401, 'Войдите в панель');
    request.panelUser = user;
    return true;
  }
}
