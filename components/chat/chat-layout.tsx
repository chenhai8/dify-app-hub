import {
	EditOutlined,
	MenuOutlined,
	MinusCircleOutlined,
	PlusCircleOutlined,
	PlusOutlined,
} from '@ant-design/icons'
import { IConversationItem } from '@/lib/core'
import { IDifyAppItem, useDifyChatStore } from '@/lib/core'
import { generateUuidV4, isTempId, useIsMobile } from '@/lib/helpers'
import { ThemeModeEnum, ThemeModeLabelEnum, useThemeContext } from '@/lib/theme'
import {
	Button,
	Dropdown,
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
import { ChevronLeft, ChevronRight, Ellipsis, List, Plus, Search } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useLocalStorageState } from 'ahooks'
import AppIcon from '@/components/chat/chatbox/app-icon'
import { AppInfo } from '@/components/chat/chatbox/app-info'
import { LucideIcon } from '@/components/shared'
import { ConversationList } from '@/components/chat/conversation-list'
import { ConversationSearch } from '@/components/chat/conversation-list/search'
import { HeaderLayout } from '@/components/shared'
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
	 * 自定义中心标题
	 */
	renderCenterTitle?: (appInfo?: IDifyAppItem['info']) => React.ReactNode
	/**
	 * 自定义右侧头部内容
	 */
	renderRightHeader?: () => React.ReactNode
	/**
	 * 是否正在加载应用配置
	 */
	initLoading: boolean
}

export default function ChatLayout(props: IChatLayoutProps) {
	const { t, i18n } = useTranslation()
	const difyApi = useDifyChatStore(s => s.difyApi)
	const { extComponents, renderCenterTitle, initLoading } = props
	const [sidebarOpen, setSidebarOpen] = useState(true)
	const [searchOpen, setSearchOpen] = useState(false)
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

	// 对话列表（包括加载和缺省状态）
	const conversationListWithEmpty = useMemo(() => {
		return (
			<Spin spinning={conversationListLoading}>
				{recentConversations.length ? (
					<ConversationList
						renameConversationPromise={onRenameConversation}
						deleteConversationPromise={onDeleteConversation}
						items={recentConversations.map(item => {
							return {
								key: item.id,
								label: item.name,
							}
						})}
						activeKey={currentConversationId}
						onActiveChange={id => {
							setCurrentConversationId(id)
						}}
					/>
				) : (
					<div className="flex h-full w-full items-center justify-center">
						<Empty
							className="pt-6"
							description={t('chat.no_data_default')}
						/>
					</div>
				)}
			</Spin>
		)
	}, [
		recentConversations,
		conversationListLoading,
		currentConversationId,
		onRenameConversation,
		onDeleteConversation,
		setCurrentConversationId,
	])

	useEffect(() => {
		useDifyChatStore.getState().setConversations(conversations)
		useDifyChatStore.getState().setCurrentConversationId(currentConversationId)
	}, [conversations, currentConversationId])

	const moreConversations = nextRecentPage && (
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
	}, [isWideScreen])

	return (
		<>
			<div className={`bg-theme-bg flex h-full min-h-0 w-full flex-col overflow-hidden`}>
				{/* 头部 */}
				<HeaderLayout
					title={renderCenterTitle?.(currentApp?.config?.info)}
					rightIcon={
						isMobile ? (
							<Dropdown
								menu={{
									className: '!pb-3 w-[80vw]',
									activeKey: currentConversationId,
									items: mobileMenuItems,
								}}
							>
								<MenuOutlined className="text-xl" />
							</Dropdown>
						) : null
					}
					renderRightIcons={
						isMobile
							? undefined
							: ({ theme, github }) => (
									<div className="flex items-center gap-4">
										<div
											className="flex cursor-pointer items-center"
											onClick={() => setIsWideScreen(!isWideScreen)}
											title={isWideScreen ? '切换窄屏' : '切换宽屏'}
										>
											<LucideIcon
												name={isWideScreen ? 'shrink' : 'stretch-horizontal'}
												size={20}
											/>
										</div>
										{theme}
										{github}
									</div>
								)
					}
				/>

				{/* Main */}
				<div className="bg-theme-main-bg flex min-h-0 flex-1 overflow-hidden rounded-t-3xl">
					{appLoading || initLoading ? (
						<div className="absolute top-0 left-0 z-50 flex h-full w-full items-center justify-center">
							<Spin spinning />
						</div>
					) : currentApp?.config ? (
						<>
							{/* 左侧对话列表 */}
							<div
								className={`hidden md:!flex ${sidebarOpen ? 'w-72' : 'w-14'} border-r-theme-splitter h-full flex-col border-0 border-r border-solid transition-all`}
							>
								{sidebarOpen ? (
									<>
										{currentApp.config.info ? <AppInfo /> : null}
										<div className="mx-4 flex justify-end">{searchButton}</div>
										{/* 添加会话 */}
										{currentApp ? (
											<Button
												disabled={disableNewButton}
												onClick={() => {
													onAddConversation()
												}}
												type="default"
												className="border-theme text-theme-text mx-4 mt-3 h-10 rounded-lg border border-solid leading-10"
												icon={<PlusOutlined className="" />}
											>
												{t('chat.new_chat')}
											</Button>
										) : null}
										{/* 🌟 对话管理 */}
										<div className="mt-3 min-h-0 flex-1 overflow-y-auto px-4">
											{conversationListWithEmpty}
											{moreConversations}
										</div>
									</>
								) : (
									<div className="flex flex-1 flex-col items-center justify-start pt-6">
										{/* 应用图标 */}
										<div className="mb-1.5 flex items-center justify-center">
											<AppIcon size="small" />
										</div>

										{/* 新增对话 */}
										<Tooltip
											title="新增对话"
											placement="right"
										>
											<span className="my-0.5 inline-flex">
												<button type="button" aria-label={t('chat.new_chat')} disabled={disableNewButton}
													className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-theme-bg focus-visible:bg-theme-bg cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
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
												className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-theme-bg focus-visible:bg-theme-bg cursor-pointer">
												<List size={18} strokeWidth={1.75} aria-hidden="true" />
											</button>
										</Popover>
										{searchButton}
									</div>
								)}

								<div className="border-theme-splitter flex h-12 items-center justify-center border-0 border-t border-solid">
									<Tooltip
										title={sidebarOpen ? t('chat.sidebar_close') : t('chat.sidebar_open')}
										placement="right"
									>
										<button type="button" aria-label={sidebarOpen ? t('chat.sidebar_close') : t('chat.sidebar_open')}
											aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}
											className="grid size-9 shrink-0 place-items-center rounded-xl text-theme-text transition-colors hover:bg-theme-bg focus-visible:bg-theme-bg cursor-pointer">
											{sidebarOpen ? <ChevronLeft size={19} strokeWidth={1.75} aria-hidden="true" />
												: <ChevronRight size={19} strokeWidth={1.75} aria-hidden="true" />}
										</button>
									</Tooltip>
								</div>
							</div>

							{/* 右侧聊天窗口 - 移动端全屏 */}
							<div className="flex min-w-0 flex-1 flex-col overflow-hidden">
								<ChatboxWrapper
									conversationListLoading={conversationListLoading}
									onAddConversation={onAddConversation}
									conversationItemsChangeCallback={() => getConversationItems(false)}
								/>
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

			{searchOpen && difyApi && (
				<ConversationSearch
					key={difyApi.options.appId}
					api={difyApi}
					onClose={() => setSearchOpen(false)}
					onSelect={item => {
						setConversations(previous => previous.some(existing => existing.id === item.id) ? previous : [...previous, item])
						setCurrentConversationId(item.id)
						setSearchOpen(false)
					}}
				/>
			)}
			{extComponents}
		</>
	)
}
