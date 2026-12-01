// @ts-nocheck
import { CloudUploadOutlined, LinkOutlined, LoadingOutlined } from '@ant-design/icons'
import { Attachments, AttachmentsProps, Sender } from '@ant-design/x'
import { IFile } from '@/lib/api'
import { useDifyChatStore } from '@/lib/core'
import { useThemeContext } from '@/lib/theme'
import { useMount } from 'ahooks'
import { Badge, Button, GetProp, GetRef, message } from 'antd'
import { RcFile } from 'antd/es/upload'
import { useSearchParams } from 'pure-react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { FileTypeMap, getDifyFileType, getFileExtByName } from './utils'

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
}

/**
 * 用户消息发送区
 */
export const MessageSender = (props: IMessageSenderProps) => {
	const { isRequesting, onSubmit, className, onCancel, disabled } = props
	const { difyApi } = useDifyChatStore()
	const currentApp = useDifyChatStore(s => s.currentApp)
	const [content, setContent] = useState('')
	const [open, setOpen] = useState(false)
	const [readingClipboard, setReadingClipboard] = useState(false)
	const [files, setFiles] = useState<GetProp<AttachmentsProps, 'items'>>([])
	const [fileIdMap, setFileIdMap] = useState<Map<string, string>>(new Map())
	const previewUrls = useRef(new Map<string, string>())
	useEffect(() => () => {
		previewUrls.current.forEach(url => URL.revokeObjectURL(url))
		previewUrls.current.clear()
	}, [])
	const recordedChunks = useRef<Blob[]>([])
	const [audio2TextLoading, setAudio2TextLoading] = useState(false)
	const attachmentsRef = useRef<GetRef<typeof Attachments>>(null)
	const senderRef = useRef<GetRef<typeof Sender>>(null)
	const { isLight } = useThemeContext()
	const currentConversationId = useDifyChatStore(s => s.currentConversationId)
	const searchParams = useSearchParams()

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

	const handleUpload = async (file: RcFile) => {
		const ext = getFileExtByName(file.name)?.toLowerCase()
		if (allowedFileTypes.length > 0 && !allowedFileTypes.includes(ext!)) {
			message.error(`不支持的文件类型: ${ext}`)
			return
		}
		const uid = file.uid || `paste-${Date.now()}-${Math.random().toString(36).slice(2)}`
		const previewUrl = URL.createObjectURL(file)
		previewUrls.current.set(uid, previewUrl)
		// 使用本地地址预览，避免附件组件反复读取原始图片后才渲染列表
		flushSync(() => {
			setOpen(true)
			setReadingClipboard(false)
			setFiles(previous => [...previous, {
				uid, name: file.name, size: file.size, type: file.type,
				status: 'uploading', description: '正在上传…',
				thumbUrl: file.type.startsWith('image/') ? previewUrl : undefined,
			}])
		})
		try {
			// 先让浏览器绘制附件，再开始上传，避免快速请求吞掉中间状态
			await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
			if (!previewUrls.current.has(uid)) return
			const result = await difyApi!.uploadFile(file)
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
		setFileIdMap(previous => { const next = new Map(previous); next.delete(uid); return next })
		setFiles(previous => previous.filter(file => file.uid !== uid))
	}

	const senderHeader = (open || readingClipboard) ? (
		<div className="border-b border-theme-border-color p-3">
			<div className="mb-2 flex items-center justify-between">
				<span role="status" aria-live="polite">
					{readingClipboard ? <><LoadingOutlined spin /> 正在读取剪贴板…</>
						: files.some(file => file.status === 'uploading') ? <><LoadingOutlined spin /> 正在上传文件…</>
						: files.some(file => file.status === 'error') ? '文件上传失败，请重试' : '附件已就绪'}
				</span>
				<Button type="text" size="small" onClick={() => { setOpen(false); setReadingClipboard(false) }}>收起</Button>
			</div>
			<div className="flex flex-wrap gap-2">
				{files.map(file => (
					<div key={file.uid} className="flex items-center gap-2 rounded border p-2">
						{file.thumbUrl && <img src={file.thumbUrl} alt={file.name} className="h-16 w-16 object-contain" />}
						<div className="max-w-40 text-xs">
							<div className="truncate">{file.name}</div>
							<div role="status">{file.status === 'uploading' && <LoadingOutlined spin />} {file.description}</div>
						</div>
						<Button type="text" size="small" onClick={() => removeAttachment(file.uid)}>移除</Button>
					</div>
				))}
			</div>
			<Attachments
				ref={attachmentsRef}
				beforeUpload={file => { void handleUpload(file); return false }}
				items={[]}
				placeholder={{ icon: <CloudUploadOutlined />, title: '点击或拖拽文件上传' }}
				getDropContainer={() => senderRef.current?.nativeElement}
			/>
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

	return (
		<div
			onKeyDownCapture={event => {
				if (enableFileUpload && !disabled && !isRequesting && !audio2TextLoading && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
					flushSync(() => setReadingClipboard(true))
				}
			}}
			onBlurCapture={() => setReadingClipboard(false)}
			onPasteCapture={event => {
				setReadingClipboard(false)
				if (!enableFileUpload || disabled || isRequesting || audio2TextLoading) return
				const pasted = event.clipboardData.files
				if (!pasted.length) return
				event.preventDefault()
				event.stopPropagation()
				if (pasted.length > 1) { message.warning('请逐个粘贴文件'); return }
				void handleUpload(pasted.item(0) as RcFile)
			}}
		>
		<Sender
			ref={senderRef}
			allowSpeech={allowSpeechConfig}
			header={senderHeader}
			value={content}
			onChange={onChange}
			prefix={
				enableFileUpload ? (
					// 附件上传按钮
					<Badge dot={files.length > 0 && !open}>
						<Button
							onClick={() => setOpen(!open)}
							icon={<LinkOutlined className="text-theme-text" />}
						/>
					</Badge>
				) : null
			}
			style={{
				boxShadow: isLight ? '0px -2px 12px 4px var(--theme-border-color)' : 'none',
			}}
			loading={isRequesting}
			disabled={disabled || audio2TextLoading}
			className={className}
			onPasteFile={
				enableFileUpload
					? (files: FileList) => {
							const firstFile = files.item(0)
							if (!firstFile) return
							if (files?.length > 1) {
								message.warning('暂不支持一次性上传多个文件，请逐个上传')
								return
							}
							void handleUpload(firstFile as RcFile)
						}
					: undefined
			}
			onSubmit={async content => {
				if (!content) {
					message.error('内容不能为空')
					return
				}
				// 当文件存在时，判断是否所有文件都已上传完成
				if (files?.length && !files.every(item => item.status === 'done')) {
					message.error('请等待所有文件上传完成')
					return
				}
				await onSubmit(content, {
					files:
						files?.map(file => {
							const fileType = getDifyFileType(
								file.name,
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
			}}
			onCancel={onCancel}
		/>
		</div>
	)
}
