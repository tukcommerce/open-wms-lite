import type { Role } from '@/types/database'
import type { AgentSupabase } from './supabase'

/**
 * The minimum every business helper needs to know about its caller.
 *
 * Two kinds of caller exist and both satisfy this shape:
 *   - `AgentContext`  — a person using the Android app / REST API (Supabase token).
 *   - `McpContext`    — the MCP server: either the same user token, or a
 *                       service token with an explicit `warehouse_id` argument.
 *
 * `user.id` is nullable because a service token has no user. Writes that need a
 * real person (deciding an approval, `scanned_by`) reject a null id instead of
 * inventing one.
 */
export interface Actor {
  supabase: AgentSupabase
  user: { id: string | null }
  role: Role
  warehouseId: string
}
