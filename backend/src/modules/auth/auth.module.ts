import { Module } from '@nestjs/common';
import { AdminsController, AuthController } from './auth.controller.ts';
import { AuthRepository } from './auth.repository.ts';
import { AuthService } from './auth.service.ts';
import { SessionGuard } from './session.guard.ts';

@Module({ controllers: [AuthController, AdminsController], providers: [AuthRepository, AuthService, SessionGuard], exports: [SessionGuard, AuthService] })
export class AuthModule {}
