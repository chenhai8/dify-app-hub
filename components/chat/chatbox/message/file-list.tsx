import { FileCard } from '@ant-design/x'
import { IMessageFileItem } from '@/lib/api'
import { useDifyChatStore } from '@/lib/core'
import { useMemo } from 'react'
import { PhotoProvider, PhotoView } from 'react-photo-view'
import 'react-photo-view/dist/react-photo-view.css'

import { completeFileUrl } from '@/components/chat/utils-index'

const triggerDownload = (blob: Blob, filename: string) => {
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = filename || 'download'
	document.body.appendChild(a)
	a.click()
	a.remove()
	URL.revokeObjectURL(url)
}

/**
 * 从 Content-Disposition 头中解析文件名
 * @param contentDisposition Content-Disposition 头值
 * @param fallback  fallback 文件名
 * @returns 解析后的文件名
 */
const parseFilenameFromCD = (contentDisposition: string | null, fallback: string) => {
	if (!contentDisposition) return fallback
	// 从 Content-Disposition 头中解析文件名
	// e.g. attachment; filename="example.pdf"
	const match = contentDisposition.match(/filename\*=UTF-8''([^;\n]+)|filename="?([^";\n]+)"?/i)
	const encoded = match?.[1]
	const plain = match?.[2]
	try {
		if (encoded) return decodeURIComponent(encoded)
		if (plain) return plain
	} catch (error) {
		console.warn(`解析文件名失败: ${error}`, contentDisposition)
	}
	return fallback
}

interface IMessageFileListProps {
	/**
	 * 消息附件列表
	 */
	files?: IMessageFileItem[]
}

/**
 * 消息附件列表展示组件
 */
export default function MessageFileList(props: IMessageFileListProps) {
	const { files: filesInProps } = props
	const { difyApi } = useDifyChatStore()
	const currentApp = useDifyChatStore(s => s.currentApp)

	/**
	 * 处理文件 URL, 如果是本地文件则补全
	 */
	const files = useMemo(() => {
		const appApiBase = currentApp?.config.requestConfig.apiBase || ''
		return (
			filesInProps?.map(item => {
				const sourceUrl = completeFileUrl(item.url, appApiBase)
				const previewUrl = item.belongs_to === 'user' && item.upload_file_id
					? difyApi?.getFilePreviewUrl(item.upload_file_id)
					: undefined
				return {
					...item,
					url: sourceUrl || previewUrl || '',
				}
			}) || []
		)
	}, [filesInProps, currentApp, difyApi])

	if (!filesInProps?.length) {
		return null
	}


	return (
		<>
			{files.map((item: IMessageFileItem) => {
				if (item.type === 'image' && item.url) {
					return (
						<PhotoProvider key={item.id}>
							<PhotoView src={item.url}>
								<img
									src={item.url}
									alt={item.filename}
									className="mr-2 h-24 w-24 cursor-zoom-in rounded-lg object-cover"
								/>
							</PhotoView>
						</PhotoProvider>
					)
				}
				return (
					<a
						title="点击下载文件"
						target="_blank"
						rel="noreferrer"
						key={item.id}
						href={item.url}
						className="cursor-pointer no-underline"
						onClick={async e => {
							if (item.belongs_to === 'assistant') {
								// 如果是 AI 生成的文件，直接使用 a 标签下载功能，因为 preview API 只能用于用户上传的文件
								return
							}
							// 否则阻止默认行为，调用专用的预览 API
							e.preventDefault()
							try {
								const result = await difyApi?.filePreview({
									file_id: item.upload_file_id as string,
									as_attachment: true,
								})

								// Case 1: API returns a fetch Response
								if (typeof Response !== 'undefined' && result instanceof Response) {
									const cd = result.headers?.get?.('content-disposition') || null
									const filename = parseFilenameFromCD(cd, item.filename)
									const blob = await result.blob()
									triggerDownload(blob, filename)
									return
								}
								console.warn('预览接口返回格式错误，无法下载', result)
							} catch (err) {
								console.error('下载失败', err)
							}
						}}
					>
						<FileCard
							key={item.id}
							name={item.filename}
							byte={item.size}
							src={item.url}
						/>
					</a>
				)
			})}
		</>
	)
}
