import { useEffect, useState } from 'react'
import { adminRole, type AdminRole } from '../admin'
import { AdminPage } from './AdminPage'

/** Settings: only shown to admins. Everyone else sees nothing. */
export function AdminCard() {
  const [role, setRole] = useState<AdminRole | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let dead = false
    void adminRole().then((r) => !dead && setRole(r))
    return () => {
      dead = true
    }
  }, [])
  if (!role) return null
  return (
    <>
      <div className="settings-card">
        <h2 className="section-title flush">Admin</h2>
        <p className="muted">Reports, warnings, suspensions and bans.</p>
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          Open admin
        </button>
      </div>
      {open && <AdminPage role={role} onBack={() => setOpen(false)} />}
    </>
  )
}
