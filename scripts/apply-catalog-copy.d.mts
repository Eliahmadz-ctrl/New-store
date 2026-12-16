export function updateDescriptions(items: unknown, updates: { id: string; name: string; previous: string; description: string }[]): any[];
export function applyCatalogCopy(client: { get(key: string): Promise<unknown>; eval(script: string, keys: string[], args: string[]): Promise<unknown> }): Promise<string>;
export function applyProductionCatalogCopy(): Promise<void>;
export const swap: string;
