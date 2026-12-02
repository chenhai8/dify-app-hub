'use client'

import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { signOut, useSession } from 'next-auth/react'
import AppIcon from './chatbox/app-icon'
import { DEFAULT_APP_SITE_SETTING, IDifyAppItem, useDifyChatStore } from '@/lib/core'
import { useRequest } from 'ahooks'
import { Button, Dropdown, Empty, message, Result, Spin } from 'antd'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useTranslation } from 'react-i18next'

import { useAuth } from '@/hooks/use-auth'
import { ThemeModeOptions, useThemeContext } from '@/lib/theme'
import appService from '@/services/app'
import { createDifyApiInstance, DifyApi } from '@/lib/dify-client'

import MainLayout from './main-layout'

const ChatLayoutInner = (props: { appList: IDifyAppItem[]; difyApi: DifyApi | null }) => {
	const currentApp = useDifyChatStore(s => s.currentApp)
	const router = useRouter()
	const { appList, difyApi } = props

	const { data: session } = useSession()
	const { setThemeMode } = useThemeContext()
	const [switching, startSwitch] = useTransition()
	const requestedApp = appList.find(item => item.id === difyApi?.options.appId)
	const activeApp = currentApp?.config.id === requestedApp?.id ? currentApp : null
	const [failedAppId, setFailedAppId] = useState<string>()
	const [loadAttempt, setLoadAttempt] = useState(0)

	useEffect(() => {
		if (!difyApi || !requestedApp) return
		let active = true
		Promise.all([
			difyApi.getAppParameters(),
			difyApi.getAppSiteSetting().catch(() => DEFAULT_APP_SITE_SETTING),
		]).then(([parameters, site]) => {
			if (active) useDifyChatStore.getState().setCurrentApp({ config: requestedApp, parameters, site: site ?? DEFAULT_APP_SITE_SETTING })
		}).catch(error => {
			if (!active) return
			console.error(error)
			setFailedAppId(requestedApp.id)
			message.error('获取应用参数失败')
		})
		return () => { active = false }
	}, [difyApi, requestedApp, loadAttempt])

	if (!difyApi || !requestedApp) return null

	return (
		<div className="bg-theme-main-bg text-theme-text flex h-full min-h-0 flex-col">
			<header className="border-theme-splitter flex min-h-14 shrink-0 items-center justify-between gap-3 border-b px-4">
				<Dropdown trigger={['click']} placement="bottomLeft" menu={{
					selectedKeys: [requestedApp.id],
					items: [
						...appList.map(item => ({ key: item.id, label: item.info?.name || item.id,
							onClick: () => { if (item.id !== requestedApp.id) startSwitch(() => router.push(`/chat/${item.id}`)) },
						})),
						{ type: 'divider' },
						{ key: 'apps', label: <Link href="/apps">查看应用列表</Link> },
						{ key: 'appearance', label: '外观', children: ThemeModeOptions.map(({ value, label }) => ({
							key: value, label, onClick: () => setThemeMode(value),
						})) },
						{ key: 'sign-out', label: '退出登录', onClick: () => void signOut({ callbackUrl: '/login' }) },
					],
				}}>
					<button type="button" aria-label={`切换应用，当前为${requestedApp.info?.name || '应用'}`}
						className="hover:bg-[var(--theme-bg-color)] flex min-w-0 cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-semibold transition-colors">
						{activeApp && <AppIcon size="small" />}
						<span className="truncate">{requestedApp.info?.name || '应用'}</span>
						{switching ? <Spin size="small" /> : <ChevronDown size={15} className="shrink-0" aria-hidden="true" />}
					</button>
				</Dropdown>
				{session?.user?.role === 'admin' && <Link href="/app-management" className="hover:bg-[var(--theme-bg-color)] shrink-0 rounded-lg px-3 py-1.5 text-sm">管理后台</Link>}
			</header>
			<div className="min-h-0 flex-1">
				{activeApp ? <MainLayout key={requestedApp.id} initLoading={false} /> : (
					<div className="grid h-full place-items-center">
						{failedAppId === requestedApp.id ? <Result status="error" title="应用加载失败" extra={<Button onClick={() => {
							setFailedAppId(undefined)
							setLoadAttempt(attempt => attempt + 1)
						}}>重试</Button>} /> : <Spin size="large" />}
					</div>
				)}
			</div>
		</div>
	)
}

const ChatLayoutWrapper = () => {
	const searchParams = useSearchParams()
	const { userId } = useAuth()
	const { t } = useTranslation()

	// Initialize globalParams from URL
	useEffect(() => {
		const isKeepAll = searchParams.get('isKeepAll')
		if (isKeepAll === 'true') {
			const params: Record<string, string> = {}
			searchParams.forEach((value, key) => {
				if (key !== 'isKeepAll') params[key] = value
			})
			useDifyChatStore.getState().setGlobalParams(params)
		}
	}, [])

	const { appId } = useParams<{ appId: string }>()
	const { data: appList, loading, error } = useRequest(async () => {
		const result = await appService.getApps()
		if (!Array.isArray(result)) throw new Error('无法获取应用列表')
		return result
	})
	const app = appId ? appList?.find(item => item.id === appId) : appList?.[0]
	const difyApi = useMemo(() => app && userId ? createDifyApiInstance({
		...app.requestConfig,
		appId: app.id,
		user: userId,
	}) : null, [app, userId])

	useEffect(() => {
		const store = useDifyChatStore.getState()
		store.setCurrentAppId(app?.id || '')
		store.setAppLoading(loading)
		store.setDifyApi(difyApi)
	}, [app?.id, loading, difyApi])

	if (error) {
		return (
			<div className="flex h-full w-full items-center justify-center">
				<Result
					status="500"
					title="加载失败"
					subTitle={error.message}
					extra={
						<Button
							type="primary"
							onClick={() => window.location.reload()}
						>
							刷新页面
						</Button>
					}
				/>
			</div>
		)
	}

	if (loading || !appList || (app && !difyApi)) {
		return (
			<div className="flex h-full w-full items-center justify-center">
				<Spin
					size="large"
					description="应用加载中..."
				/>
			</div>
		)
	}

	if (!app || !difyApi) {
		return (
			<div className="flex h-full w-full items-center justify-center">
				<Empty description={t('app.no_config_default_text')}><Link href="/apps" className="hub-action">返回应用列表</Link></Empty>
			</div>
		)
	}

	return (
		<ChatLayoutInner
			appList={appList}
			difyApi={difyApi}
		/>
	)
}

export default ChatLayoutWrapper
