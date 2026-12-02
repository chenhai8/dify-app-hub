'use client'

import { AppModeLabels } from '@/lib/core'
import { useRequest } from 'ahooks'
import { Empty, Spin, message } from 'antd'
import { Bot } from 'lucide-react'
import Link from 'next/link'

import appService from '@/services/app'

export default function AppListPage() {
	const { data: list, loading, error, refresh } = useRequest(() => appService.getApps(), {
		onError: error => {
			message.error('获取应用列表失败')
			console.error(error)
		},
	})

	return (
		<main className="bg-theme-main-bg text-theme-text h-full min-h-0 overflow-y-auto">
			<div className="mx-auto w-full max-w-3xl px-5 py-8 md:px-8">
				<h1 className="mb-5 text-2xl font-semibold tracking-tight">应用列表</h1>
				{loading && !list && <div className="grid min-h-36 place-items-center"><Spin /></div>}
				{error && <div role="alert" className="flex items-center gap-3 py-4 text-sm">
					应用列表加载失败 <button type="button" className="hub-action" onClick={refresh}>重试</button>
				</div>}
				{!loading && !error && !list?.length && <Empty description="暂无应用数据，请联系管理员配置" />}
				<ul>
					{list?.map(item => (
						<li key={item.id} className="border-theme-splitter flex items-center gap-3 border-b py-4">
							<div className="bg-theme-bg text-theme-text grid size-10 shrink-0 place-items-center rounded-xl">
								<Bot size={19} strokeWidth={1.65} aria-hidden="true" />
							</div>
							<div className="min-w-0 flex-1">
								<h2 className="truncate font-medium">{item.info?.name || '应用信息缺失'}</h2>
								{item.info?.description && <p className="text-theme-desc line-clamp-2 text-xs leading-relaxed">{item.info.description}</p>}
								{item.info?.mode && <p className="text-theme-desc mt-0.5 text-xs">{[AppModeLabels[item.info.mode], ...(item.info.tags ?? [])].filter(Boolean).join(' · ')}</p>}
							</div>
							{item.info && <Link href={`/chat/${item.id}`} aria-label={`打开${item.info.name}`} className="hub-action shrink-0">打开</Link>}
						</li>
					))}
				</ul>
			</div>
		</main>
	)
}
