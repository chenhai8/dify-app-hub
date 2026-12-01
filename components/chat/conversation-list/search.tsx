import { Button, Empty, Input, Modal } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'

import type { IConversationItem } from '@/lib/core'
import type { DifyApi } from '@/lib/dify-client'

interface ConversationSearchProps {
	api: DifyApi
	onClose: () => void
	onSelect: (conversation: IConversationItem) => void
}

const SEARCH_PAGE_SIZE = 100
const SEARCH_BATCH_SIZE = 5

export function ConversationSearch({ api, onClose, onSelect }: ConversationSearchProps) {
	const [keyword, setKeyword] = useState('')
	const [from, setFrom] = useState('')
	const [to, setTo] = useState('')
	const [busy, setBusy] = useState(false)
	const [searched, setSearched] = useState(false)
	const [error, setError] = useState('')
	const [results, setResults] = useState<IConversationItem[]>([])
	const [nextPage, setNextPage] = useState<string>()
	const run = useRef(0)

	useEffect(() => () => { run.current += 1 }, [])

	const resetSearch = () => {
		run.current += 1
		setBusy(false)
		setSearched(false)
		setError('')
		setResults([])
		setNextPage(undefined)
	}

	const search = async (cursor?: string) => {
		if (from && to && from > to) {
			setError('开始日期不能晚于结束日期')
			return
		}
		const id = ++run.current
		const query = keyword.trim().toLocaleLowerCase()
		const start = from ? dayjs(from).startOf('day').unix() : -Infinity
		const end = to ? dayjs(to).endOf('day').unix() : Infinity
		setBusy(true)
		setSearched(true)
		setError('')
		if (!cursor) {
			setResults([])
			setNextPage(undefined)
		}

		try {
			let lastId = cursor
			for (let page = 0; page < SEARCH_BATCH_SIZE; page += 1) {
				const result = await api.listConversations({ last_id: lastId, limit: SEARCH_PAGE_SIZE, sort_by: '-updated_at' })
				if (id !== run.current) return
				if (!Array.isArray(result?.data)) throw new Error('无效的会话列表响应')
				const items: IConversationItem[] = result.data
				const matches = items.filter(item => item.updated_at >= start && item.updated_at <= end
					&& item.name.toLocaleLowerCase().includes(query))
				setResults(previous => [...new Map([...previous, ...matches].map(item => [item.id, item])).values()])
				const last = items.at(-1)
				if (!result.has_more || !last || last.id === lastId || last.updated_at < start) {
					setNextPage(undefined)
					break
				}
				lastId = last.id
				setNextPage(lastId)
			}
		} catch {
			if (id === run.current) setError('搜索失败，请重试')
		} finally {
			if (id === run.current) setBusy(false)
		}
	}

	return (
		<Modal open title="搜索对话" footer={null} onCancel={onClose}>
			<form className="space-y-3" onSubmit={event => { event.preventDefault(); void search() }}>
				<Input autoFocus allowClear placeholder="搜索会话标题，包含两年前的对话" aria-label="会话标题"
					value={keyword} onChange={event => { setKeyword(event.target.value); resetSearch() }} />
				<div className="flex flex-wrap items-end gap-2">
					<label className="flex flex-col gap-1 text-xs">更新日期从
						<Input type="date" value={from} max={to || undefined}
							onChange={event => { setFrom(event.target.value); resetSearch() }} />
					</label>
					<label className="flex flex-col gap-1 text-xs">到
						<Input type="date" value={to} min={from || undefined}
							onChange={event => { setTo(event.target.value); resetSearch() }} />
					</label>
					<Button type="primary" htmlType="submit" loading={busy}>搜索</Button>
				</div>
			</form>
			{error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
			{results.length > 0 && (
				<ul className="mt-3 max-h-[45dvh] overflow-y-auto">
					{results.map(item => (
						<li key={item.id}>
							<button type="button" onClick={() => onSelect(item)}
								className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg p-2 text-left hover:bg-theme-bg">
								<span className="min-w-0 truncate">{item.name}</span>
								<time className="shrink-0 text-theme-desc text-xs">{dayjs.unix(item.updated_at).format('YYYY-MM-DD')}</time>
							</button>
						</li>
					))}
				</ul>
			)}
			{!busy && !error && searched && results.length === 0 && !nextPage && <Empty description="没有匹配的对话" />}
			{nextPage && <Button type="text" loading={busy} onClick={() => void search(nextPage)}>继续搜索更早的对话</Button>}
		</Modal>
	)
}
