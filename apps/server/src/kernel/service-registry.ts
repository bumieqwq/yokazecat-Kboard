export interface ServiceToken<T> {
  readonly id: string;
  /** 仅用于 TypeScript 类型推断占位，运行期无实际值。 */
  readonly __brand?: T;
}

export function createServiceToken<T>(id: string): ServiceToken<T> {
  return { id };
}

/** 类型安全的内核服务注册表，供各插件模块按契约暴露和获取服务。 */
export class ServiceRegistry {
  private readonly entries = new Map<string, unknown>();

  public provide<T>(token: ServiceToken<T>, instance: T): void {
    if (this.entries.has(token.id)) {
      throw new Error(`重复注册服务令牌：${token.id}`);
    }
    this.entries.set(token.id, instance);
  }

  public get<T>(token: ServiceToken<T>): T {
    if (!this.entries.has(token.id)) {
      throw new Error(`未找到已注册的服务令牌：${token.id}`);
    }
    return this.entries.get(token.id) as T;
  }

  public optional<T>(token: ServiceToken<T>): T | undefined {
    return this.entries.get(token.id) as T | undefined;
  }

  public has<T>(token: ServiceToken<T>): boolean {
    return this.entries.has(token.id);
  }
}
