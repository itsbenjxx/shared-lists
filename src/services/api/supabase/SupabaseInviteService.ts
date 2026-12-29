import type { SupabaseClient } from '@supabase/supabase-js';
import type { Role } from '../../../core/validation';
import { ApiError, type InviteService } from '../types';
import { isTransientStatus } from './errors';

export class SupabaseInviteService implements InviteService {
  constructor(private readonly client: SupabaseClient) {}

  async inviteMember(listId: string, email: string, role: Exclude<Role, 'owner'>): Promise<void> {
    const { error, status } = await this.client.rpc('add_member_by_email', {
      p_list_id: listId,
      p_email: email,
      p_role: role,
    });
    if (!error) return;
    if (isTransientStatus(status)) throw new ApiError('network');
    if (error.message.includes('invite_failed')) throw new ApiError('invite_failed');
    throw new ApiError('unknown');
  }
}
