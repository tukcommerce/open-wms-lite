import type { Role } from '@/types/database'
import { ApiError } from './errors'
import type { AgentSupabase } from './supabase'

export interface UserSummary {
  id: string
  email: string | null
  full_name: string | null
  role: Role
  warehouse_id: string | null
  warehouse_name: string | null
  warehouse_address: string | null
}

/** Profile + warehouse name, as returned by /auth/login and /me. */
export async function loadUserSummary(supabase: AgentSupabase, userId: string): Promise<UserSummary> {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, warehouse_id')
    .eq('id', userId)
    .maybeSingle()
  if (error || !profile) {
    throw new ApiError(403, 'PROFILE_NOT_FOUND', '프로필을 찾을 수 없습니다')
  }

  let warehouse: { name: string; address: string | null } | null = null
  if (profile.warehouse_id) {
    const { data } = await supabase
      .from('warehouses')
      .select('name, address')
      .eq('id', profile.warehouse_id)
      .maybeSingle()
    warehouse = data ?? null
  }

  return {
    id: profile.id,
    email: profile.email ?? null,
    full_name: profile.full_name ?? null,
    role: profile.role as Role,
    warehouse_id: profile.warehouse_id ?? null,
    warehouse_name: warehouse?.name ?? null,
    warehouse_address: warehouse?.address ?? null,
  }
}
