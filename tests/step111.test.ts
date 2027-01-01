import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sql = readFileSync('supabase/step-111.sql', 'utf8')

describe('step 111', () => {
  it('ends a one-to-one call when either person leaves', () => {
    expect(sql).toContain('n > (case when direct then 1 else 0 end)')
  })
  it('lets only signed-in people end a call for everyone', () => {
    expect(sql).toContain('revoke all on function public.call_end_all(uuid) from public, anon')
    expect(sql).toContain("i.role = 'host'")
  })
})
