// Who may do what in a workspace. The server enforces the same rules; these decide what the app shows.
export type WsRole = 'owner' | 'admin' | 'member'

export const canManage = (role: WsRole | null | undefined) => role === 'owner' || role === 'admin'

/** May `mine` remove `theirs`? Admins remove members; only the owner removes admins; nobody removes the owner. */
export function canRemove(mine: WsRole, theirs: WsRole): boolean {
  if (theirs === 'owner') return false
  if (mine === 'owner') return true
  return mine === 'admin' && theirs === 'member'
}

/** Only the owner promotes or demotes admins. */
export const canSetRole = (mine: WsRole, theirs: WsRole) => mine === 'owner' && theirs !== 'owner'

export const ROLE_LABEL: Record<WsRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }
