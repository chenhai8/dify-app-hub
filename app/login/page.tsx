'use client'

import { Button, Form, Input, message } from 'antd'
import { getSession, signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'

interface LoginForm {
	email: string
	password: string
}

export default function LoginPage() {
	const [loading, setLoading] = useState(false)
	const searchParams = useSearchParams()
	const initEmail = searchParams.get('email') || ''

	const onFinish = async (values: LoginForm) => {
		setLoading(true)
		try {
			const result = await signIn('credentials', {
				email: values.email,
				password: values.password,
				redirect: false,
			})

			if (result?.error) {
				message.error('登录失败，请检查邮箱和密码')
			} else {
				message.success('登录成功')
				// 获取会话信息并跳转
				const session = await getSession()
				if (session) {
					window.location.assign('/apps')
				}
			}
		} catch (error) {
			console.error('登录过程中发生错误', error)
			message.error('登录过程中发生错误')
		} finally {
			setLoading(false)
		}
	}

	return (
		<main className="bg-theme-main-bg text-theme-text grid min-h-dvh place-items-center px-6 py-12">
			<section className="w-full max-w-[340px]" aria-labelledby="login-heading">
				<h1 id="login-heading" className="mb-6 text-2xl font-semibold tracking-tight">登录 App Hub</h1>

				<Form
					name="login"
					onFinish={onFinish}
					layout="vertical"
					size="large"
					initialValues={initEmail ? { email: initEmail } : undefined}
				>
					<Form.Item
						name="email"
						label="邮箱"
						rules={[
							{ required: true, message: '请输入邮箱地址' },
							{ type: 'email', message: '请输入有效的邮箱地址' },
						]}
					>
						<Input
							autoComplete="username"
							className="!rounded-xl"
							placeholder="邮箱地址"
						/>
					</Form.Item>

					<Form.Item
						name="password"
						label="密码"
						rules={[{ required: true, message: '请输入密码' }]}
					>
						<Input.Password
							autoComplete="current-password"
							className="!rounded-xl"
							placeholder="密码"
						/>
					</Form.Item>

					<Form.Item>
						<Button
							type="primary"
							htmlType="submit"
							className="hub-login-submit w-full !rounded-xl"
							loading={loading}
						>
							登录
						</Button>
					</Form.Item>
					<div className="text-theme-desc text-center text-xs">账号及密码请联系管理员</div>
				</Form>
			</section>
		</main>
	)
}
