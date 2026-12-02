import { Button, DatePicker, Input, Modal } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'

import type { IConversationItem } from '@/lib/core'
import type { DifyApi } from '@/lib/dify-client'

export interface ConversationFilters {
	keyword: string
	from: string
	to: string
}

const EMPTY_FILTERS: ConversationFilters = { keyword: '', from: '', to: '' }
const SEARCH_PAGE_SIZE = 100
const SEARCH_BATCH_SIZE = 5

export function useConversationSearch(api?: DifyApi | null) {
	const [filters, setFilters] = useState(EMPTY_FILTERS)
	const [results, setResults] = useState<IConversationItem[]>([])
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')
	const [nextPage, setNextPage] = useState<string>()
	const run = useRef(0)
	const active = Boolean(filters.keyword || filters.from || filters.to)

	const clear = () => {
		run.current += 1
		setFilters(EMPTY_FILTERS)
		setResults([])
		setBusy(false)
		setError('')
		setNextPage(undefined)
	}

	useEffect(() => {
		clear()
		return () => { run.current += 1 }
	}, [api])

	const search = async (criteria: ConversationFilters, cursor?: string) => {
		if (!api) return
		if (!criteria.keyword && !criteria.from && !criteria.to) {
			clear()
			return
		}

		const id = ++run.current
		const keyword = criteria.keyword.toLocaleLowerCase()
		const start = criteria.from ? dayjs(criteria.from).startOf('day').unix() : -Infinity
		const end = criteria.to ? dayjs(criteria.to).endOf('day').unix() : Infinity
		setFilters(criteria)
		setBusy(true)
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
					&& item.name.toLocaleLowerCase().includes(keyword))
				setResults(previous => [...new Map([...previous, ...matches].map(item => [item.id, item])).values()])
				const last = items.at(-1)
				if (!result.has_more || !last || last.id === lastId || last.updated_at < start) {
					setNextPage(undefined)
					break
				}
				lastId = last.id
				setNextPage(lastId)
			}
		} catch (error) {
			if (id !== run.current) return
			console.error(error)
			setError('搜索失败，请重试')
		} finally {
			if (id === run.current) setBusy(false)
		}
	}

	return {
		active, filters, results, busy, error, nextPage, clear, search,
		removeResult: (id: string) => setResults(previous => previous.filter(item => item.id !== id)),
		renameResult: (id: string, name: string) => setResults(previous => previous.map(item => item.id === id ? { ...item, name } : item)),
	}
}

interface ConversationSearchProps {
	filters: ConversationFilters
	onClose: () => void
	onClear: () => void
	onSearch: (filters: ConversationFilters) => void
}

export function ConversationSearch({ filters, onClose, onClear, onSearch }: ConversationSearchProps) {
	const [draft, setDraft] = useState(filters)
	const [dateOpen, setDateOpen] = useState<'from' | 'to' | null>(null)
	const invalid = Boolean(draft.from && draft.to && draft.from > draft.to)

	return (
		<Modal open title="搜索对话" footer={null} onCancel={onClose}>
			<form className="space-y-4 pt-2" onSubmit={event => {
				event.preventDefault()
				if (!invalid) onSearch({ ...draft, keyword: draft.keyword.trim() })
			}}>
				<Input autoFocus allowClear placeholder="搜索会话标题，包含两年前的对话" aria-label="会话标题"
					value={draft.keyword} onChange={event => setDraft({ ...draft, keyword: event.target.value })} />
				<div className="grid grid-cols-2 gap-3">
					{(['from', 'to'] as const).map(field => (
						<div key={field} className="min-w-0">
							<label htmlFor={`conversation-search-${field}`} className="mb-1 block text-xs text-theme-desc">
								{field === 'from' ? '起始日期' : '结束日期'}
							</label>
							<DatePicker id={`conversation-search-${field}`} className="w-full cursor-pointer" inputReadOnly
								open={dateOpen === field} onOpenChange={open => setDateOpen(current => open ? field : current === field ? null : current)}
								placeholder="选择日期" value={draft[field] ? dayjs(draft[field]) : null}
								onChange={date => setDraft(current => ({ ...current, [field]: date?.format('YYYY-MM-DD') ?? '' }))} />
						</div>
					))}
				</div>
				{invalid && <p role="alert" className="text-red-600">起始日期不能晚于结束日期</p>}
				<div className="flex justify-end gap-2">
					<Button type="text" onClick={onClear}>清空</Button>
					<Button type="primary" htmlType="submit" disabled={invalid}>搜索</Button>
				</div>
			</form>
		</Modal>
	)
}
