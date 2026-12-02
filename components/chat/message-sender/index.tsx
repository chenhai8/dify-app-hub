// @ts-nocheck
import { CheckCircleFilled, ExclamationCircleFilled, LoadingOutlined } from '@ant-design/icons'
import { AttachmentsProps, Sender } from '@ant-design/x'
import { IFile } from '@/lib/api'
import { useDifyChatStore } from '@/lib/core'
import { ChevronUp, Paperclip, Plus, Send, X } from 'lucide-react'
import { useMount } from 'ahooks'
import { Badge, Button, GetProp, GetRef, message } from 'antd'
import { useSearchParams } from 'pure-react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PhotoProvider, PhotoView } from 'react-photo-view'
import 'react-photo-view/dist/react-photo-view.css'

import { FileTypeMap, getDifyFileType, getFileExtByName } from './utils'

const UPLOAD_STATUS_MIN_MS = 450
const PREVIEW_READY_TIMEOUT_MS = 1500
const PREPARING_PREVIEW = '正在准备预览…'
const UPLOADING_ATTACHMENT = '正在上传…'
const CLIPBOARD_HINT_TIMEOUT_MS = 2000

interface IMessageSenderProps {
	/**
	 * 类名
	 */
	className?: string
	/**
	 * 是否正在请求
	 */
	isRequesting: boolean
	/**
	 * 提交事件
	 * @param value 问题-文本
	 * @param files 问题-文件
	 */
	onSubmit: (
		value: string,
		options?: {
			files?: IFile[]
			inputs?: Record<string, unknown>
		},
	) => void
	/**
	 * 取消事件
	 */
	onCancel: () => void
	/**
	 * 是否禁用输入
	 */
	disabled?: boolean
	prefill?: { text: string }
}

/**
 * 用户消息发送区
 */
export const MessageSender = (props: IMessageSenderProps) => {
	const { isRequesting, onSubmit, className, onCancel, disabled, prefill } = props
	const { difyApi } = useDifyChatStore()
	const currentApp = useDifyChatStore(s => s.currentApp)
	const [content, setContent] = useState('')
	const [open, setOpen] = useState(false)
	const clipboardHint = useRef<HTMLSpanElement>(null)
	const pasteShortcutAt = useRef<number>()
	const clipboardHintTimeout = useRef<ReturnType<typeof setTimeout>>()
	const filePicker = useRef<HTMLInputElement>(null)

	const stopClipboardHint = () => {
		clearTimeout(clipboardHintTimeout.current)
		if (clipboardHint.current) clipboardHint.current.hidden = true
		pasteShortcutAt.current = undefined
	}

	useEffect(() => () => clearTimeout(clipboardHintTimeout.current), [])
	const [files, setFiles] = useState<GetProp<AttachmentsProps, 'items'>>([])
	const [fileIdMap, setFileIdMap] = useState<Map<string, string>>(new Map())
	const previewUrls = useRef(new Map<string, string>())
	const pendingPreviews = useRef(new Map<string, () => void>())
	useEffect(() => () => {
		previewUrls.current.forEach(url => URL.revokeObjectURL(url))
		previewUrls.current.clear()
		pendingPreviews.current.forEach(ready => ready())
	}, [])
	const recordedChunks = useRef<Blob[]>([])
	const [audio2TextLoading, setAudio2TextLoading] = useState(false)
	const senderRef = useRef<GetRef<typeof Sender>>(null)
	const currentConversationId = useDifyChatStore(s => s.currentConversationId)
	const searchParams = useSearchParams()

	useEffect(() => {
		if (!prefill) return
		setContent(prefill.text)
		senderRef.current?.focus({ cursor: 'end' })
	}, [prefill])

	// 初始化时，从 URL 参数中获取 sender_text 并解码
	useMount(() => {
		const originalSenderText = searchParams.get('sender_text') || ''
		if (originalSenderText) {
			try {
				const decodedSenderText = decodeURIComponent(originalSenderText)
				setContent(decodedSenderText)
			} catch (error) {
				console.warn('Failed to decode sender_text parameter:', error)
				// Fallback: use the original text as-is
				setContent(originalSenderText)
			}
		}
	})

	// 监听对话切换时，自动聚焦输入框
	useEffect(() => {
		senderRef.current?.focus()
	}, [currentConversationId])

	const onChange = (value: string) => {
		setContent(value)
	}

	const allowedFileTypes = useMemo(() => {
		if (!currentApp?.parameters?.file_upload) {
			return []
		}
		const result: string[] = []
		currentApp.parameters.file_upload.allowed_file_types?.forEach(item => {
			if (FileTypeMap.get(item)) {
				result.push(...((FileTypeMap.get(item) as string[]) || []))
			}
		})
		return result
	}, [currentApp?.parameters?.file_upload])

	const waitForPreview = (uid: string) => new Promise<void>(resolve => {
		const ready = () => {
			clearTimeout(timeout)
			pendingPreviews.current.delete(uid)
			resolve()
		}
		const timeout = setTimeout(ready, PREVIEW_READY_TIMEOUT_MS)
		pendingPreviews.current.set(uid, ready)
	})

	const closeAttachments = () => {
		setOpen(false)
		stopClipboardHint()
		pendingPreviews.current.forEach(ready => ready())
	}

	const handleUpload = async (file: File, pasteTiming?: { shortcutAt?: number; eventAt: number; fileReadyAt: number }) => {
		const ext = getFileExtByName(file.name)?.toLowerCase()
		if (allowedFileTypes.length > 0 && !allowedFileTypes.includes(ext!)) {
			message.error(`不支持的文件类型: ${ext}`)
			return
		}
		const uid = `attachment-${Date.now()}-${Math.random().toString(36).slice(2)}`
		const isImage = file.type.startsWith('image/')
		const previewUrl = URL.createObjectURL(file)
		const previewReady = isImage ? waitForPreview(uid) : Promise.resolve()
		previewUrls.current.set(uid, previewUrl)
		setOpen(true)
		setFiles(previous => [...previous, {
			uid, name: file.name, size: file.size, type: file.type,
			status: 'uploading', description: isImage ? PREPARING_PREVIEW : UPLOADING_ATTACHMENT,
			thumbUrl: isImage ? previewUrl : undefined,
		}])
		try {
			// 等本地缩略图触发 load，再让浏览器先绘制这一帧
			await previewReady
			await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
			if (!previewUrls.current.has(uid)) return
			setFiles(previous => previous.map(item => item.uid === uid
				? { ...item, description: UPLOADING_ATTACHMENT } : item))
			const startedAt = performance.now()
			const result = await difyApi!.uploadFile(file)
			const completedAt = performance.now()
			if (pasteTiming) {
				const { shortcutAt, eventAt, fileReadyAt } = pasteTiming
				console.info('[App Hub paste timing]', {
					shortcutToPasteMs: shortcutAt == null ? undefined : Math.round(eventAt - shortcutAt),
					readClipboardFileMs: Math.round(fileReadyAt - eventAt),
					previewToUploadMs: Math.round(startedAt - fileReadyAt),
					uploadRequestMs: Math.round(completedAt - startedAt),
				})
			}
			const remaining = UPLOAD_STATUS_MIN_MS - (completedAt - startedAt)
			if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
			if (!result?.id) throw new Error('上传接口未返回文件标识')
			if (!previewUrls.current.has(uid)) return
			setFileIdMap(previous => new Map(previous).set(uid, result.id))
			setFiles(previous => previous.map(item => item.uid === uid
				? { ...item, status: 'done', description: '上传完成' } : item))
		} catch (error) {
			if (!previewUrls.current.has(uid)) return
			console.error('文件上传失败', error)
			setFiles(previous => previous.map(item => item.uid === uid
				? { ...item, status: 'error', description: '上传失败，请移除后重试' } : item))
			message.error('文件上传失败，请移除附件后重试')
		}
	}

	const removeAttachment = (uid: string) => {
		const url = previewUrls.current.get(uid)
		if (url) URL.revokeObjectURL(url)
		previewUrls.current.delete(uid)
		pendingPreviews.current.get(uid)?.()
		setFileIdMap(previous => { const next = new Map(previous); next.delete(uid); return next })
		setFiles(previous => previous.filter(file => file.uid !== uid))
	}

	const uploadStatus = files.some(file => file.description === UPLOADING_ATTACHMENT) ? UPLOADING_ATTACHMENT
		: files.some(file => file.description === PREPARING_PREVIEW) ? PREPARING_PREVIEW
		: files.some(file => file.status === 'error') ? '上传失败，请重试' : ''

	const senderHeader = open ? (
		<div className="px-3 pt-3">
			<PhotoProvider>
				<div className="flex items-center gap-2 rounded-2xl px-1 pt-1">
					<div className="flex max-h-32 min-w-0 flex-1 flex-wrap items-center gap-2 overflow-y-auto">
						{files.map(file => (
							<div key={file.uid} className="group relative shrink-0 rounded-xl bg-theme-main-bg">
								{file.thumbUrl ? (
									<PhotoView src={file.thumbUrl}>
										<button type="button" aria-label={`预览图片 ${file.name}`} className="block cursor-zoom-in rounded-xl">
											<img src={file.thumbUrl} alt="" decoding="async" className="h-14 w-14 rounded-xl object-contain"
												onLoad={() => pendingPreviews.current.get(file.uid)?.()}
												onError={() => pendingPreviews.current.get(file.uid)?.()} />
										</button>
									</PhotoView>
								) : (
									<div className="max-w-36 truncate px-7 py-3 text-xs" title={file.name}>{file.name}</div>
								)}
								<span role="img" aria-label={file.description} title={file.description}
									className="pointer-events-none absolute top-1 left-1 flex rounded-full bg-theme-main-bg text-sm">
									{file.status === 'done' && <CheckCircleFilled style={{ color: '#16843d' }} />}
									{file.description === UPLOADING_ATTACHMENT && <LoadingOutlined spin className="text-blue-600" />}
									{file.status === 'error' && <ExclamationCircleFilled className="text-red-600" />}
								</span>
								<button type="button" aria-label={`移除附件 ${file.name}`}
									className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer place-items-center rounded-full bg-red-600 text-white transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100"
									onClick={() => removeAttachment(file.uid)}>
									<X size={13} strokeWidth={2} aria-hidden="true" />
								</button>
							</div>
						))}
						<button type="button" aria-label="添加附件" title="添加附件"
							className="grid size-9 cursor-pointer place-items-center rounded-xl bg-theme-main-bg text-theme-text transition-opacity hover:opacity-75"
							onClick={() => filePicker.current?.click()}>
							<Plus size={18} strokeWidth={1.75} aria-hidden="true" />
						</button>
						<span role="status" aria-live="polite" className="text-theme-desc text-xs">
							{uploadStatus && <>
								{uploadStatus === UPLOADING_ATTACHMENT && <LoadingOutlined spin className="mr-1" />}
								{uploadStatus}
							</>}
						</span>
					</div>
					<button type="button" aria-label="收起附件" title="收起附件"
						className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-theme-desc transition-colors hover:bg-theme-main-bg hover:text-theme-text"
						onClick={closeAttachments}>
						<ChevronUp size={17} strokeWidth={1.75} aria-hidden="true" />
					</button>
				</div>
			</PhotoProvider>
		</div>
	) : null

	const [recording, setRecording] = useState(false)
	const mediaRecorder = useRef<MediaRecorder | null>(null)

	/**
	 * 语音转文本配置
	 */
	const allowSpeechConfig = useMemo(() => {
		if (!currentApp?.parameters?.speech_to_text?.enabled) {
			return false
		}
		return {
			recording,
			onRecordingChange: async nextRecording => {
				if (nextRecording) {
					try {
						// First, get any audio stream to trigger permission prompt
						// and make device labels available to enumerateDevices()
						let stream = await navigator.mediaDevices.getUserMedia({ audio: true })

						// Now labels are available — find a real microphone
						const devices = await navigator.mediaDevices.enumerateDevices()
						const realMic = devices.find(
							d =>
								d.kind === 'audioinput' &&
								d.label &&
								!/(?:BlackHole|Virtual|Soundflower|Loopback)/i.test(d.label),
						)
						if (realMic && realMic.deviceId !== 'default') {
							// Switch to the real mic, stop the temporary stream
							stream.getTracks().forEach(t => t.stop())
							stream = await navigator.mediaDevices.getUserMedia({
								audio: { deviceId: { exact: realMic.deviceId } },
							})
						}
						mediaRecorder.current = new MediaRecorder(stream)

						mediaRecorder.current.ondataavailable = event => {
							if (event.data.size > 0) {
								recordedChunks.current = [...recordedChunks.current, event.data]
							}
						}

						mediaRecorder.current.onstop = () => {
							const blob = new Blob(recordedChunks.current, {
								type: 'audio/webm',
							})
							setAudio2TextLoading(true)
							setContent('正在识别...')
							difyApi
								?.audio2Text?.(blob as File)
								.then((res: any) => {
									setContent(res.text)
									recordedChunks.current = []
								})
								.catch((error: any) => {
									console.error('语音转文本错误', error)
									message.error(`语音转文本错误: ${error}`)
									setContent('')
								})
								.finally(() => {
									setAudio2TextLoading(false)
								})
						}

						mediaRecorder.current.start()
					} catch (error) {
						console.error('Error accessing microphone:', error)
					}
				} else {
					mediaRecorder.current?.stop()
				}

				setRecording(nextRecording)
			},
		} as GetProp<typeof Sender, 'allowSpeech'>
	}, [currentApp, recording, difyApi])

	// 是否允许文件上传
	const enableFileUpload = currentApp?.parameters?.file_upload?.enabled

	const canAddAttachment = enableFileUpload && !disabled && !isRequesting && !audio2TextLoading
	const hasImage = files.some(file => Boolean(file.thumbUrl))
	const imageOnly = !content.trim() && hasImage
	const canSubmitImage = !disabled && !audio2TextLoading && !isRequesting
		&& files.every(file => file.status === 'done' && fileIdMap.has(file.uid))
	const sendIcon = <Send size={16} className="-scale-x-100" aria-hidden="true" />

	const submitMessage = async (text: string) => {
		if (!text.trim() && !hasImage) {
			message.error('内容不能为空')
			return
		}
		// 当文件存在时，判断是否所有文件都已上传完成
		if (files?.length && !files.every(item => item.status === 'done')) {
			message.error('请等待所有文件上传完成')
			return
		}
		await onSubmit(text.trim() ? text : '', {
			files:
				files?.map(file => {
					const fileType = getDifyFileType(
						file.name.toLowerCase(),
						currentApp?.parameters?.file_upload?.allowed_file_types || [],
					)
					return {
						...file,
						type: fileType || 'custom',
						transfer_method: 'local_file',
						upload_file_id: fileIdMap.get(file.uid) as string,
					}
				}) || [],
		})
		setContent('')
		previewUrls.current.forEach(url => URL.revokeObjectURL(url))
		previewUrls.current.clear()
		setFileIdMap(new Map())
		setFiles([])
		setOpen(false)
	}

	return (
		<div className="relative"
			onKeyDownCapture={event => {
				if (canAddAttachment && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
					pasteShortcutAt.current = performance.now()
					if (clipboardHint.current) clipboardHint.current.hidden = false
					clearTimeout(clipboardHintTimeout.current)
					clipboardHintTimeout.current = setTimeout(stopClipboardHint, CLIPBOARD_HINT_TIMEOUT_MS)
				}
			}}
			onBlurCapture={stopClipboardHint}
			onPasteCapture={event => {
				const eventAt = performance.now()
				const shortcutAt = pasteShortcutAt.current
				let attachmentQueued = false
				try {
					if (!canAddAttachment) return
					const items = Array.from(event.clipboardData.items).filter(item => item.kind === 'file')
					const count = items.length || event.clipboardData.files.length
					if (!count) return
					event.preventDefault()
					event.stopPropagation()
					if (count > 1) { message.warning('请逐个粘贴文件'); return }
					const file = items[0]?.getAsFile() ?? event.clipboardData.files.item(0)
					if (!file) return
					attachmentQueued = true
					void handleUpload(file, searchParams.get('debugPaste') === '1'
						? { shortcutAt, eventAt, fileReadyAt: performance.now() }
						: undefined)
				} finally {
					if (attachmentQueued && shortcutAt != null) {
						// 让提示覆盖到本地附件进入页面，避免在同一帧里出现又消失
						requestAnimationFrame(() => setTimeout(() => {
							if (pasteShortcutAt.current === shortcutAt) stopClipboardHint()
						}, 0))
					} else {
						stopClipboardHint()
					}
				}
			}}
			onDragOver={event => {
				if (canAddAttachment && event.dataTransfer.types.includes('Files')) event.preventDefault()
			}}
			onDrop={event => {
				if (!canAddAttachment || !event.dataTransfer.files.length) return
				event.preventDefault()
				if (event.dataTransfer.files.length > 1) { message.warning('请逐个拖入文件'); return }
				const file = event.dataTransfer.files.item(0)
				if (file) void handleUpload(file)
			}}
		>
		<span ref={clipboardHint} hidden role="status" className="pointer-events-none absolute bottom-full left-2 z-10 mb-2 rounded-full bg-theme-bg px-3 py-1.5 text-xs text-theme-text shadow-sm">
			<LoadingOutlined spin className="mr-1" /> 正在粘贴…
		</span>
		<input type="file" ref={filePicker} hidden accept={allowedFileTypes.map(type => `.${type}`).join(',')}
			onChange={event => {
				const file = event.target.files?.item(0)
				event.target.value = ''
				if (canAddAttachment && file) void handleUpload(file)
			}}
		/>
		<Sender
			ref={senderRef}
			allowSpeech={allowSpeechConfig}
			header={senderHeader}
			value={content}
			onChange={onChange}
			suffix={false}
			placeholder="输入问题，或粘贴截图…"
			loading={isRequesting}
			disabled={disabled || audio2TextLoading}
			className={`hub-composer ${className ?? ''}`}
			onSubmit={submitMessage}
			onKeyDown={event => {
				if (imageOnly && canSubmitImage && event.key === 'Enter' && !event.nativeEvent.isComposing
					&& !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
					event.preventDefault()
					void submitMessage('')
					return false
				}
			}}
			footer={(defaultActions, { components: { SendButton, SpeechButton } }) => (
				<div className="flex items-center justify-between gap-2 px-2 pb-2">
					<div className="flex items-center gap-2">
						{enableFileUpload && (
							<Badge dot={files.length > 0 && !open}>
								<Button type="text" className="!rounded-full" aria-label={open ? '收起附件' : '打开附件'}
									aria-expanded={open} icon={<Paperclip size={17} strokeWidth={1.75} aria-hidden="true" />}
									onClick={() => open ? closeAttachments() : setOpen(true)} />
							</Badge>
						)}
					</div>
					{isRequesting ? defaultActions : (
						<div className="flex items-center gap-2">
							{allowSpeechConfig && <SpeechButton />}
							{imageOnly ? (
								<Button type="primary" className="!rounded-xl" aria-label="发送图片" disabled={!canSubmitImage}
									icon={sendIcon} onClick={() => void submitMessage('')} />
							) : <SendButton aria-label="发送" className="!rounded-xl" icon={sendIcon} />}
						</div>
					)}
				</div>
			)}
			onCancel={onCancel}
		/>
		</div>
	)
}
