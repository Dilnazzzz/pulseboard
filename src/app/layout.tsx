import './globals.css'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'PulseBoard',
  description: 'Who used the app yesterday, where people stopped, and which reports never landed.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="container py-6">
          <header className="mb-6 flex items-center justify-between">
            <h1 className="text-2xl font-semibold">PulseBoard</h1>
            <nav className="space-x-4 text-sm">
              <a className="hover:underline" href="/">Today</a>
              <a className="hover:underline" href="/explorer">One person</a>
              <a className="hover:underline" href="/events">Actions</a>
              <a className="hover:underline" href="/funnels">Funnels</a>
              <a className="hover:underline" href="/reports">Reports</a>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  )
}

