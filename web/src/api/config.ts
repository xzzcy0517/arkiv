import type { PublicConfig } from '../types';
import { get } from './http';

export function fetchPublicConfig(): Promise<PublicConfig> {
  return get<PublicConfig>('/config/public');
}
