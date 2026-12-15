// The public waitlist lives on its own site (the waitlist-site/ folder, its own Vercel project), so that nobody can
// reach the real app's sign-up by trimming the address. The app only knows where that site is.
export const WAITLIST_URL = 'https://kinspirit-waitlist.vercel.app'

/** Old shared links (kinspirit.vercel.app/waitlist or /join) are sent on to the waitlist site. */
export const isWaitlistPath = (path: string) => /^\/(waitlist|join)\/?$/i.test(path)
