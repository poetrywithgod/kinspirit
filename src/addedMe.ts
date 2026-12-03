import { useSyncExternalStore } from 'react'
import { addedMe, markAddedSeen, type AddedMe } from './api'

// People who added me and whom I have not added back. Feeds the number on the Contacts icon and the
// "Added you" list at the top of Contacts.
let list: AddedMe[] = []
const subs = new Set<() => void>()
const publish = (next: AddedMe[]) => {
  list = next
  subs.forEach((f) => f())
}

export async function refreshAddedMe(): Promise<void> {
  try {
    publish(await addedMe())
  } catch {
    // not set up yet, or offline: keep what we have
  }
}

/** The person opened the Contacts tab: they have now seen who added them. */
export async function markAddedSeenNow(): Promise<void> {
  if (!list.some((p) => !p.seen)) return
  publish(list.map((p) => ({ ...p, seen: true })))
  try {
    await markAddedSeen()
  } catch {
    // will be marked next time
  }
}

/** The list as it is right now (the hooks below are the way to read it in screens). */
export const currentAddedMe = (): AddedMe[] => list

/** Someone I just added back no longer needs to be in the list. */
export const dropAddedMe = (id: string) => publish(list.filter((p) => p.id !== id))
export const clearAddedMe = () => publish([])

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}
export const useAddedMe = (): AddedMe[] => useSyncExternalStore(subscribe, () => list)
export const useAddedMeUnseen = (): number => useAddedMe().filter((p) => !p.seen).length
