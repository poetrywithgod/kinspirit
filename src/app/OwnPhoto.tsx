import { useCallback, useRef, useState } from 'react'
import { ApiError, updateAvatar } from '../api'
import { PhotoCropper } from '../PhotoCropper'
import { Lightbox } from './Lightbox'

/**
 * Your own profile photo. Tapping it shows the photo full screen; a separate "Change photo" button there
 * (or in Settings) opens the picker. With no photo yet, tapping goes straight to the picker.
 */
export function useOwnPhoto(avatar: string | null, username: string, onAvatarChange: (url: string) => void) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [viewing, setViewing] = useState(false)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const closeCropper = useCallback((m?: string) => {
    setCropFile(null)
    if (m) setMsg(m)
  }, [])
  const save = (dataUrl: string) => {
    setCropFile(null)
    setBusy(true)
    setMsg('')
    updateAvatar(dataUrl)
      .then((url) => {
        onAvatarChange(url)
        setMsg('Photo updated.')
      })
      .catch((e: unknown) => setMsg(e instanceof ApiError ? e.message : 'Could not update your photo. Try again.'))
      .finally(() => setBusy(false))
  }

  const change = () => fileRef.current?.click()
  const view = () => (avatar ? setViewing(true) : change())

  const node = (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) {
            setMsg('')
            setViewing(false)
            setCropFile(f)
          }
          e.target.value = ''
        }}
      />
      {cropFile && <PhotoCropper file={cropFile} onCancel={closeCropper} onDone={save} />}
      {viewing && avatar && (
        <Lightbox src={avatar} name={`@${username}`} onClose={() => setViewing(false)} action={{ label: 'Change photo', onClick: change }} />
      )}
    </>
  )
  return { view, change, node, busy, msg }
}
