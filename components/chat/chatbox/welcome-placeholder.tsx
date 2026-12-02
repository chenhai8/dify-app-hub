import { useDifyChatStore } from '@/lib/core'
import { FormInstance } from 'antd'
import DOMPurify from 'dompurify'

import AppInputWrapper from './app-input-wrapper'

interface IWelcomePlaceholderProps {
	/**
	 * 是否展示提示项
	 */
	showPrompts: boolean
	/**
	 * 点击提示项时触发的回调函数
	 */
	onPromptItemClick: (content: string) => void
	/**
	 * 表单是否填写
	 */
	formFilled: boolean
	/**
	 * 表单填写状态改变回调
	 */
	onStartConversation: (formValues: Record<string, unknown>) => void
	/**
	 * 当前对话 ID
	 */
	conversationId?: string
	/**
	 * 应用入参的表单实例
	 */
	entryForm: FormInstance<Record<string, unknown>>
}

/**
 * 对话内容区的欢迎占位符
 */
export const WelcomePlaceholder = (props: IWelcomePlaceholderProps) => {
	const { onPromptItemClick, showPrompts } = props
	const currentApp = useDifyChatStore(s => s.currentApp)

	const openingStatement = currentApp?.parameters?.opening_statement
	const suggestions = currentApp?.parameters?.suggested_questions ?? []
	return (
		<div className="mx-auto flex w-full flex-col gap-4 px-4 md:max-w-[720px] md:px-6">
			{showPrompts && (openingStatement || suggestions.length > 0) && (
				<div className="mx-auto max-w-[36rem] py-2 text-center">
					{openingStatement && (
						<div className="text-theme-desc text-sm leading-relaxed font-normal [&_*]:!font-normal [&_*]:!text-sm">
							{/<[^>]*>/.test(openingStatement)
								? <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(openingStatement) }} />
								: <p className="whitespace-pre-line">{openingStatement}</p>}
						</div>
					)}
					{suggestions.length > 0 && (
						<div className="mt-3 flex flex-wrap justify-center gap-2">
							{suggestions.map(question => (
								<button type="button" key={question} onClick={() => onPromptItemClick(question)}
									className="bg-theme-bg text-theme-text cursor-pointer rounded-xl px-3 py-2 text-sm hover:opacity-80">
									{question}
								</button>
							))}
						</div>
					)}
				</div>
			)}
			<AppInputWrapper formFilled={props.formFilled} onStartConversation={props.onStartConversation} entryForm={props.entryForm} />
		</div>
	)
}
