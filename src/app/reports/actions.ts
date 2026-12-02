'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { replayOne, replayRejected } from '@/lib/ingest/replay'

async function finish(sent: number, unsent: number, next: string) {
  revalidatePath('/')
  revalidatePath('/reports')
  const dest = next === '/reports' ? '/reports' : '/'
  redirect(`${dest}?sent=${sent}&unsent=${unsent}`)
}

export async function resendAll(formData: FormData) {
  const result = await replayRejected()
  await finish(result.sent, result.failed, String(formData.get('next') || '/'))
}

export async function resendOne(formData: FormData) {
  const id = String(formData.get('id') || '')
  const result = id ? await replayOne(id) : 'failed'
  const sent = result === 'sent' ? 1 : 0
  const unsent = result === 'failed' ? 1 : 0
  await finish(sent, unsent, '/reports')
}
