import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Confirm your email | TradeMemo',
  robots: { index: false, follow: false },
}

export default function EmailConfirmationLayout({ children }: { children: ReactNode }) {
  return children
}
