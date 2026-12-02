import {
	EditOutlined,
	MinusCircleOutlined,
	PlusCircleOutlined,
} from '@ant-design/icons'
import { IConversationItem } from '@/lib/core'
import { useDifyChatStore } from '@/lib/core'
import { generateUuidV4, isTempId, useIsMobile } from '@/lib/helpers'
import { ThemeModeEnum, ThemeModeLabelEnum, useThemeContext } from '@/lib/theme'
import {
	Button,
	Dropdown,
	Drawer,
	Empty,
	Form,
	GetProp,
	Input,
	message,
	Modal,
	Popover,
	Radio,
	Spin,
	Tooltip,
} from 'antd'
import dayjs from 'dayjs'
import { ChevronLeft, ChevronRight, Ellipsis, List, Maximize2, Minimize2, Plus, Search } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useLocalStorageState } from 'ahooks'
import { LucideIcon } from '@/components/shared'
import { ConversationList } from '@/components/chat/conversation-list'
import { ConversationSearch, useConversationSearch } from '@/components/chat/conversation-list/search'
import ChatboxWrapper from '@/components/chat/chatbox-wrapper'
import { DEFAULT_CONVERSATION_NAME } from '@/components/chat/constants-index'
import { useLatest } from '@/hooks/use-latest'
import { useTranslation } from 'react-i18next'

const SIDEBAR_PAGE_SIZE = 15

const recentConversationStart = () => dayjs().subtract(2, 'year').unix()

interface IChatLayoutProps {
	/**
	 * 扩展的 JSX 元素, 如抽屉/弹窗等
	 */
	extComponents?: React.ReactNode
	/**
	 * 是否正在加载应用配置
	 */
	initLoading: boolean
}

export default function ChatLayout(props: IChatLayoutProps) {
	const { t, i18n } = useTranslation()
	const difyApi = useDifyChatStore(s => s.difyApi)
	const { extComponents, initLoading } = props
	const [sidebarOpen, setSidebarOpen] = useState(true)
	const [searchOpen, setSearchOpen] = useState(false)
	const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false)
	const historySearch = useConversationSearch(difyApi)
	const [nextRecentPage, setNextRecentPage] = useState<string>()
	const [loadingMore, setLoadingMore] = useState(false)
	const listRun = useRef(0)
	const { themeMode, setThemeMode } = useThemeContext()
	const appLoading = useDifyChatStore(s => s.appLoading)
	const currentApp = useDifyChatStore(s => s.currentApp)
	const [renameForm] = Form.useForm()
	const [conversations, setConversations] = useState<IConversationItem[]>([])
	const [currentConversationId, setCurrentConversationId] = useState<string>('')
	const currentConversationInfo = useMemo(() => {
		return conversations?.find(item => item.id === currentConversationId)
	}, [conversations, currentConversationId])
	const isMobile = useIsMobile()

	// 创建 Dify API 实例
	const searchParams = useSearchParams()
	const [conversationListLoading, setCoversationListLoading] = useState<boolean>(false)
	const latestCurrentConversationId = useLatest(currentConversationId)

	useEffect(() => {
		if (!currentApp?.config) {
			return
		}
		setConversations([])
		setSearchOpen(false)
		setNextRecentPage(undefined)
		setLoadingMore(false)
		setCurrentConversationId('')
		latestCurrentConversationId.current = ''
		getConversationItems().then(() => {
			const isNewConversation = searchParams.get('isNewCvst') === '1'
			if (isNewConversation) {
				onAddConversation()
			}
		})
	}, [currentApp?.config])

	/**
	 * 获取对话列表
	 */
	const getConversationItems = useEffectEvent(
		async (showLoading = true, completedConversationId?: string, cursor?: string) => {
			const requestId = ++listRun.current
			if (cursor) setLoadingMore(true)
			// 首次回复返回正式 ID 后同步侧栏，避免临时会话使新增按钮一直禁用
			if (completedConversationId) {
				latestCurrentConversationId.current = completedConversationId
				setCurrentConversationId(completedConversationId)
			}
			if (showLoading) {
				setCoversationListLoading(true)
			}
			try {
				const result = await difyApi?.listConversations({ limit: SIDEBAR_PAGE_SIZE, last_id: cursor, sort_by: '-updated_at' })
				if (listRun.current !== requestId) return
				if (!Array.isArray(result?.data)) throw new Error('无效的会话列表响应')
				const items: IConversationItem[] = result.data
				const cutoff = recentConversationStart()
				const recent = items.filter(item => item.updated_at >= cutoff)
				const last = items.at(-1)
				setNextRecentPage(result.has_more && last && last.updated_at >= cutoff && last.id !== cursor ? last.id : undefined)
				setConversations(previous => {
					const retained = cursor ? previous : previous.filter(item => item.id === latestCurrentConversationId.current)
					const byId = new Map([...retained, ...recent].map(item => [item.id, item]))
					return [...byId.values()].sort((left, right) => right.updated_at - left.updated_at)
				})
				if (!latestCurrentConversationId.current) {
					if (recent[0]) setCurrentConversationId(recent[0].id)
					else onAddConversation()
				}
			} catch (error) {
				if (listRun.current !== requestId) return
				console.error(error)
				message.error(`获取会话列表失败: ${error}`)
			} finally {
				if (listRun.current === requestId) {
					setCoversationListLoading(false)
					setLoadingMore(false)
				}
			}
		},
	)

	/**
	 * 添加临时新对话(要到第一次服务器响应有效的对话 ID 时才真正地创建完成)
	 */
	const onAddConversation = () => {
		// 创建新对话
		const newKey = `temp_${generateUuidV4()}`
		// 使用函数式更新保证状态一致性（修复潜在竞态条件）
		setConversations(prev => {
			return [
				{
					id: newKey,
					name: DEFAULT_CONVERSATION_NAME,
					created_at: dayjs().unix(),
					inputs: {},
					introduction: '',
					status: 'normal',
					updated_at: dayjs().unix(),
				},
				...(prev || []),
			]
		})
		setCurrentConversationId(newKey)
	}

	/**
	 * 重命名对话
	 */
	const onRenameConversation = async (conversationId: string, name: string) => {
		await difyApi?.renameConversation({
			conversation_id: conversationId,
			name,
		})
		setConversations(previous => previous.map(item => item.id === conversationId ? { ...item, name } : item))
		historySearch.renameResult(conversationId, name)
		getConversationItems()
	}

	/**
	 * 重命名会话
	 * @param conversation 会话对象
	 */
	const handleRenameConversation = () => {
		renameForm.setFieldsValue({
			name: currentConversationInfo?.name,
		})
		Modal.confirm({
			centered: true,
			destroyOnHidden: true,
			title: t('chat.rename'),
			content: (
				<Form
					form={renameForm}
					className="mt-3"
				>
					<Form.Item name="name">
						<Input placeholder={t('chat.rename_placeholder')} />
					</Form.Item>
				</Form>
			),
			onOk: async () => {
				await renameForm.validateFields()
				const values = await renameForm.validateFields()
				await onRenameConversation(currentConversationId, values.name)
				message.success(t('chat.rename_success'))
			},
		})
	}

	/**
	 * 删除对话
	 */
	const onDeleteConversation = async (conversationId: string) => {
		if (isTempId(conversationId)) {
			setConversations(prev => {
				const newConversations = prev.filter(item => item.id !== conversationId)
				// 删除当前对话
				if (conversationId === currentConversationId) {
					// 如果列表不为空，则选择第一个作为当前对话
					if (newConversations.length) {
						setCurrentConversationId(newConversations[0].id)
					} else {
						// 如果列表为空，则创建一个新的临时对话
						onAddConversation()
					}
				}
				return newConversations
			})
		} else {
			await difyApi?.deleteConversation(conversationId)
			historySearch.removeResult(conversationId)
			setConversations(previous => previous.filter(item => item.id !== conversationId))
			if (conversationId === currentConversationId) {
				setCurrentConversationId('')
			}
			getConversationItems()
			return Promise.resolve()
		}
	}

	const disableNewButton = useMemo(() => {
		return conversations?.some(item => isTempId(item.id))
	}, [conversations])

	const mobileMenuItems: GetProp<typeof Dropdown, 'menu'>['items'] = (() => {
		const actionMenus: GetProp<typeof Dropdown, 'menu'>['items'] = [
			{ key: 'search_conversations', icon: <Search size={16} />, label: '搜索对话', onClick: () => setSearchOpen(true) },
			{
				key: 'add_conversation',
				icon: <PlusCircleOutlined />,
				label: t('chat.new_chat'),
				disabled: disableNewButton,
				onClick: () => {
					onAddConversation()
				},
			},
			{
				key: 'rename_conversation',
				icon: <EditOutlined />,
				label: t('chat.rename'),
				disabled: isTempId(currentConversationId),
				onClick: () => {
					handleRenameConversation()
				},
			},
			{
				key: 'delete_conversation',
				icon: <MinusCircleOutlined />,
				label: t('chat.delete'),
				disabled: isTempId(currentConversationId),
				danger: true,
				onClick: () => {
					Modal.confirm({
						centered: true,
						title: t('chat.delete_confirm_title'),
						content: t('chat.delete_confirm_content'),
						okText: t('common.delete'),
						cancelText: t('common.cancel'),
						onOk: async () => {
							// 执行删除操作
							await onDeleteConversation(currentConversationId)
							message.success(t('chat.delete_success'))
						},
					})
				},
			},
			{
				type: 'divider',
			},
		]

		const i18nLanguageMenus: GetProp<typeof Dropdown, 'menu'>['items'] = [
			{
				key: 'language',
				label: '语言',
				type: 'group',
				children: [
					{
						key: 'zh-CN',
						label: (
							<Radio.Group
								value={i18n.language}
								onChange={e => {
									i18n.changeLanguage(e.target.value)
								}}
							>
								<Radio value="en">英文</Radio>
								<Radio value="zh">中文</Radio>
							</Radio.Group>
						),
					},
				],
			},
		]

		const conversationListMenus: GetProp<typeof Dropdown, 'menu'>['items'] = [
			{
				key: 'view-mode',
				type: 'group',
				children: [
					{
						key: 'light',
						label: (
							<Radio.Group
								key="view-mode"
								optionType="button"
								value={themeMode}
								onChange={e => {
									setThemeMode(e.target.value as ThemeModeEnum)
								}}
							>
								<Radio value={ThemeModeEnum.SYSTEM}>{ThemeModeLabelEnum.SYSTEM}</Radio>
								<Radio value={ThemeModeEnum.LIGHT}>{ThemeModeLabelEnum.LIGHT}</Radio>
								<Radio value={ThemeModeEnum.DARK}>{ThemeModeLabelEnum.DARK}</Radio>
							</Radio.Group>
						),
					},
				],
				label: t('system.theme'),
			},
			{
				type: 'divider',
			},
			{
				type: 'group',
				label: t('chat.chat_list'),
				children: conversations?.length
					? conversations.map(item => {
							return {
								key: item.id,
								label: item.name,
								onClick: () => {
									setCurrentConversationId(item.id)
								},
							}
						})
					: [
							{
								key: 'no_conversation',
								label: t('chat.no_data_default'),
								disabled: true,
							},
						],
			},
		]

		if (isTempId(currentConversationId)) {
			return [...actionMenus.slice(0, 1), ...conversationListMenus]
		}

		return [...actionMenus, ...i18nLanguageMenus, ...conversationListMenus]
	})()

	const recentConversations = useMemo(() => {
		const cutoff = recentConversationStart()
		return conversations.filter(item => item.updated_at >= cutoff)
	}, [conversations])

	const visibleConversations = historySearch.active ? historySearch.results : recentConversations
	const selectConversation = (id: string) => {
		const item = historySearch.results.find(result => result.id === id)
		if (item) {
			setConversations(previous => previous.some(existing => existing.id === id) ? previous : [...previous, item])
		}
		setCurrentConversationId(id)
		setMobileHistoryOpen(false)
	}

	const conversationListWithEmpty = (
		<>
			<div className="mb-1 flex items-center justify-between px-2 text-xs text-theme-desc">
				<span>{historySearch.active ? '搜索结果' : '最近对话'}</span>
				{historySearch.active && <Button size="small" type="text" onClick={historySearch.clear}>清空</Button>}
			</div>
			<Spin spinning={!historySearch.active && conversationListLoading}>
				{visibleConversations.length > 0 ? (
					<ConversationList
						renameConversationPromise={onRenameConversation}
						deleteConversationPromise={onDeleteConversation}
						items={visibleConversations.map(item => ({ key: item.id, label: item.name,
							...(historySearch.active && { date: dayjs.unix(item.updated_at).format('YYYY-MM-DD') }),
						}))}
						activeKey={currentConversationId}
						onActiveChange={selectConversation}
					/>
				) : (!historySearch.busy && !historySearch.error && (
					<Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
						description={historySearch.active ? '没有匹配的对话' : t('chat.no_data_default')} />
				))}
			</Spin>
			{historySearch.busy && <div role="status" className="flex items-center gap-2 px-2 py-3 text-xs text-theme-desc"><Spin size="small" /> 正在搜索…</div>}
			{historySearch.error && (
				<div role="alert" className="px-2 pt-2 text-xs">
					{historySearch.error}
					<Button size="small" type="link" onClick={() => void historySearch.search(historySearch.filters)}>重试</Button>
				</div>
			)}
			{historySearch.nextPage && !historySearch.busy && !historySearch.error && (
				<Button type="text" size="small" block onClick={() => void historySearch.search(historySearch.filters, historySearch.nextPage)}>
					继续搜索更早的对话
				</Button>
			)}
		</>
	)

	useEffect(() => {
		useDifyChatStore.getState().setConversations(conversations)
		useDifyChatStore.getState().setCurrentConversationId(currentConversationId)
	}, [conversations, currentConversationId])

	const moreConversations = !historySearch.active && nextRecentPage && (
		<Button type="text" className="mt-1 w-full" icon={<Ellipsis size={18} />} loading={loadingMore}
			title="加载更多最近两年的会话" aria-label="加载更多最近两年的会话"
			onClick={() => void getConversationItems(false, undefined, nextRecentPage)} />
	)

	const searchButton = (
		<Button type="text" title="搜索对话" aria-label="搜索对话" icon={<Search size={17} strokeWidth={1.75} />}
			onClick={() => setSearchOpen(true)} />
	)

	const [isWideScreen, setIsWideScreen] = useLocalStorageState('dify-app-hub-wide-screen', {
		defaultValue: false,
	})

	useEffect(() => {
		document.documentElement.classList.toggle('wide-screen', isWideScreen)
		return () => { document.documentElement.classList.remove('wide-screen') }
	}, [isWideScreen])

	return (
		<>
			<div className={`bg-theme-bg flex h-full min-h-0 w-full flex-col overflow-hidden`}>
				{/* Main */}
				<div className="bg-theme-main-bg flex min-h-0 flex-1 overflow-hidden">
					{appLoading || initLoading ? (
						<div className="absolute top-0 left-0 z-50 flex h-full w-full items-center justify-center">
							<Spin spinning />
						</div>
					) : currentApp?.config ? (
						<>
							{/* 左侧对话列表 */}
							<div
								className={`hidden md:!flex ${sidebarOpen ? 'w-60' : 'w-14'} bg-theme-bg border-r-theme-splitter h-full shrink-0 flex-col border-r transition-[width]`}
							>
								{sidebarOpen ? (
									<>
										<div className="mx-3 mt-4 flex shrink-0 items-center gap-2">
											<Button
												disabled={disableNewButton}
												onClick={onAddConversation}
												type="text"
												className="hub-new-chat min-w-0 flex-1 !justify-start !rounded-xl !font-medium"
												icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
											>
												{t('chat.new_chat')}
											</Button>
											{searchButton}
										</div>
										{/* 🌟 对话管理 */}
										<div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3">
											{conversationListWithEmpty}
											{moreConversations}
										</div>
									</>
								) : (
									<div className="flex flex-1 flex-col items-center justify-start pt-6">
										{/* 新增对话 */}
										<Tooltip
											title="新增对话"
											placement="right"
										>
											<span className="my-0.5 inline-flex">
												<button type="button" aria-label={t('chat.new_chat')} disabled={disableNewButton}
													className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-[var(--theme-splitter-color)] focus-visible:bg-[var(--theme-splitter-color)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
													onClick={onAddConversation}>
													<Plus size={19} strokeWidth={1.75} aria-hidden="true" />
												</button>
											</span>
										</Tooltip>

										<Popover
											content={
												<div className="max-h-[50vh] overflow-auto pr-3">
													{conversationListWithEmpty}
													{moreConversations}
												</div>
											}
											title="对话列表"
											trigger="click"
											placement="rightTop"
										>
											<button type="button" aria-label="对话列表"
												className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-[var(--theme-splitter-color)] focus-visible:bg-[var(--theme-splitter-color)] cursor-pointer">
												<List size={18} strokeWidth={1.75} aria-hidden="true" />
											</button>
										</Popover>
										{searchButton}
									</div>
								)}

								<div className="flex h-12 shrink-0 items-center justify-center gap-1">
									<Tooltip
										title={sidebarOpen ? t('chat.sidebar_close') : t('chat.sidebar_open')}
										placement="right"
									>
										<button type="button" aria-label={sidebarOpen ? t('chat.sidebar_close') : t('chat.sidebar_open')}
											aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}
											className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-[var(--theme-splitter-color)] focus-visible:bg-[var(--theme-splitter-color)] cursor-pointer">
											{sidebarOpen ? <ChevronLeft size={19} strokeWidth={1.75} aria-hidden="true" />
												: <ChevronRight size={19} strokeWidth={1.75} aria-hidden="true" />}
										</button>
									</Tooltip>
									{sidebarOpen && (
										<Button type="text" title={isWideScreen ? '切换窄屏' : '切换宽屏'}
											aria-label={isWideScreen ? '切换窄屏' : '切换宽屏'}
											icon={isWideScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
											onClick={() => setIsWideScreen(!isWideScreen)} />
									)}
								</div>
							</div>

							{/* 右侧聊天窗口 - 移动端全屏 */}
							<div className="flex min-w-0 flex-1 flex-col overflow-hidden">
								<div className="flex h-12 shrink-0 items-center gap-2 px-4 md:px-6">
									{isMobile && <Button type="text" aria-label="打开历史会话" icon={<List size={18} />}
										onClick={() => setMobileHistoryOpen(true)} />}
									<h1 className="truncate text-sm font-semibold" title={currentConversationInfo?.name}>
										{!currentConversationId || isTempId(currentConversationId) ? t('chat.new_chat') : currentConversationInfo?.name || t('chat.new_chat')}
									</h1>
									{isMobile && <Dropdown menu={{ activeKey: currentConversationId, items: mobileMenuItems }} trigger={['click']}>
										<Button type="text" aria-label="对话操作" icon={<Ellipsis size={18} />} />
									</Dropdown>}
								</div>
								<div className="min-h-0 flex-1">
								<ChatboxWrapper
									conversationListLoading={conversationListLoading}
									onAddConversation={onAddConversation}
									conversationItemsChangeCallback={getConversationItems}
								/>
								</div>
							</div>
						</>
					) : (
						<div className="flex h-full w-full items-center justify-center">
							<Empty
								description={t('app.no_config_default_text')}
								className="text-base"
							/>
						</div>
					)}
				</div>
			</div>

			{isMobile && <Drawer placement="left" title="历史会话" size={300}
				open={mobileHistoryOpen && !searchOpen} onClose={() => setMobileHistoryOpen(false)}
				extra={searchButton}>
				{conversationListWithEmpty}
				{moreConversations}
			</Drawer>}
			{searchOpen && difyApi && (
				<ConversationSearch
					filters={historySearch.filters}
					onClose={() => setSearchOpen(false)}
					onClear={() => { historySearch.clear(); setSearchOpen(false) }}
					onSearch={filters => {
						setSearchOpen(false)
						if (isMobile) setMobileHistoryOpen(true)
						else setSidebarOpen(true)
						void historySearch.search(filters)
					}}
				/>
			)}
			{extComponents}
		</>
	)
}
