import type { ReactNode } from 'react'
import Link from 'next/link'

import AdminHeaderTitle from './admin-header-title'

export default function AdminPageLayout({ children }: { children: ReactNode }) {
	return (
		<div className="hub-admin bg-theme-main-bg text-theme-text flex h-dvh min-h-0 flex-col">
			<header className="border-theme-splitter shrink-0 border-b">
				<div className="mx-auto flex min-h-14 w-full max-w-[88rem] flex-wrap items-center justify-between gap-2 px-5 py-2 md:px-8">
					<Link href="/apps" className="hover:bg-theme-bg rounded-lg px-2 py-1.5 text-sm font-semibold">Dify App Hub</Link>
					<AdminHeaderTitle />
				</div>
			</header>
			<main className="min-h-0 flex-1 overflow-y-auto py-7">
				<div className="mx-auto max-w-[88rem] px-5 md:px-8">{children}</div>
			</main>
		</div>
	)
}
