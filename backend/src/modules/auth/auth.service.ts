import { createHash, randomBytes, scryptSync, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import { AuthRepository } from './auth.repository.ts';

const scryptAsync = promisify(scrypt);
const sessionSeconds = 12 * 60 * 60;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const dummySalt = randomBytes(16).toString('hex');
const dummyHash = scryptSync('invalid-credentials', dummySalt, 32).toString('hex');

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 32) as Buffer;
  return `${salt}:${hash.toString('hex')}`;
}

export type PanelUser = { id: number; login: string };

function passwordOf(input: Record<string, unknown>) {
  const { password } = input;
  if (typeof password !== 'string' || password.length < 12 || password.length > 256 || !password.trim()) {
    throw new ApiError(400, 'Укажите пароль от 12 до 256 символов');
  }
  if (password !== input.confirmPassword) throw new ApiError(400, 'Пароли не совпадают');
  return password;
}

function credentials(input: Record<string, unknown>) {
    const login = typeof input.login === 'string' ? input.login.trim() : '';
    const { password } = input;
    if (login.length > 100 || !/^[\p{L}\p{N}._-]{3,100}$/u.test(login)) {
      throw new ApiError(400, 'Укажите логин из 3–100 букв, цифр, точек, дефисов или подчёркиваний');
    }
    if (typeof password !== 'string' || password.length < 12 || password.length > 256 || !password.trim()) {
      throw new ApiError(400, 'Укажите пароль от 12 до 256 символов');
    }
    return { login, password };
}

@Injectable()
export class AuthService {
  constructor(private readonly repository: AuthRepository) {}

  list() { return this.repository.list(); }
  async needsSetup() { return (await this.repository.count()) === 0; }

  async setup(input: Record<string, unknown>) {
    if (!await this.needsSetup()) throw new ApiError(409, 'Первый администратор уже создан. Войдите в панель.');
    const { login, password } = credentials(input);
    if (password !== input.confirmPassword) throw new ApiError(400, 'Пароли не совпадают');
    const token = randomBytes(32).toString('base64url');
    const user = await this.repository.createFirst(login, await hashPassword(password), hashToken(token), new Date(Date.now() + sessionSeconds * 1000));
    if (!user) throw new ApiError(409, 'Первый администратор уже создан. Войдите в панель.');
    return { user, token };
  }

  async create(input: Record<string, unknown>) {
    const { login, password } = credentials(input);
    const admin = await this.repository.create(login, await hashPassword(password));
    if (!admin) throw new ApiError(409, 'Администратор с таким логином уже существует');
    return admin;
  }

  async changePassword(id: number, input: Record<string, unknown>, actorId: number, token: string) {
    const admin = await this.repository.replacePassword(id, await hashPassword(passwordOf(input)), actorId === id && token ? hashToken(token) : undefined);
    if (!admin) throw new ApiError(404, 'Администратор не найден');
    return admin;
  }

  async remove(id: number) {
    const admin = await this.repository.remove(id);
    if (!admin) throw new ApiError(404, 'Администратор не найден');
    if (admin === 'last') throw new ApiError(409, 'Нельзя удалить последнего администратора');
    return admin;
  }

  async signIn(input: Record<string, unknown>, previous: string) {
    const { login, password } = input;
    if (typeof login !== 'string' || typeof password !== 'string' || login.length > 100 || password.length > 256) {
      throw new ApiError(400, 'Проверьте данные для входа');
    }
    const user = await this.repository.byLogin(login.trim());
    const [salt, expected] = (user?.passwordHash ?? `${dummySalt}:${dummyHash}`).split(':');
    const actual = await scryptAsync(password, salt, 32) as Buffer;
    const valid = timingSafeEqual(actual, Buffer.from(expected, 'hex'));
    if (!user || !valid) throw new ApiError(401, 'Неверный логин или пароль');

    const token = randomBytes(32).toString('base64url');
    await this.repository.saveSession(user.id, hashToken(token), new Date(Date.now() + sessionSeconds * 1000), previous ? hashToken(previous) : undefined);
    return token;
  }

  getUser(token: string) { return token ? this.repository.sessionUser(hashToken(token)) : null; }
  signOut(token: string) { return this.repository.revoke(hashToken(token)); }
}

export function sessionCookie(token: string, secure: boolean) {
  return `session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionSeconds : 0}${secure ? '; Secure' : ''}`;
}
