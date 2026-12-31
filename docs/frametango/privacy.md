# FrameTango Privacy Policy

**Effective date · 2026-12-31 UTC**

This Privacy Policy applies to the FrameTango AI image and video canvas at `frametango.com` and `www.frametango.com`.

## Signing in with Google

When the Google button is available, your browser connects to Google to display it. Google can receive network and browser details, including your IP address and the site origin. If you continue, Google sends a signed ID token through your browser to FrameTango. We check its signature, intended recipient, timing and one-time challenge to prevent misuse.

We use your Google account identifier (`sub`) to find your account. We check your email address and its verification status for eligibility and duplicate accounts. A Gmail address or Google-hosted domain information (`hd`) helps determine whether to mark the address as verified locally. The token may contain your name or profile picture. The sign-in service does not copy these into your profile or store the raw Google token in the account or link records. This flow requests no access to Gmail messages, contacts or Drive.

If new accounts are enabled and you qualify, we create an account with a generated username, a hash of a randomly generated password, your email, its normalized form and a verification flag. We store the Google identifier with the internal account and site IDs and the time of linking, so you can sign in again. Later sign-ins use the saved identifier and do not automatically replace the account email. A matching email alone does not link an existing account. Use the original method to sign in first.

The sign-in service verifies the token with Google's public keys. It does not send the token or Google identifier to model or payment providers as part of sign-in. Your Google email becomes the account email on registration. Account administrators can access account information, and requesting a password reset sends that address to the email delivery service.

## Email and abuse prevention

Password sign-in checks your username or email and password. Email registration stores your username, email and a password hash. For registration and password resets, Cloudflare Email Sending receives the recipient, sender and reply-to addresses and the message, including its purpose and a single-use code. The code expires in five minutes. The server keeps a keyed digest to check the code. Password resets invalidate existing sessions.

When enabled, [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/) checks sign-in, registration, code requests and password resets. Cloudflare processes signals such as IP address, browser and connection details, site key and origin to detect abuse and improve bot detection. We send the challenge token to Cloudflare and check the result, site and action. A failed check can block the request.

## Your projects, sharing and purchases

We process prompts, uploads, canvas layouts, settings, task history and results to save projects and run the tools you choose. Generation sends the prompt and required inputs or media links to the selected model service. Storage and delivery providers may handle files. People you invite or share links with may see shared content. Publishing can make it public.

For paid features, payment providers process order and payment information. We record orders, payment status, credits and usage to manage your balance and investigate issues. Support requests include your contact details and what you choose to send.

## Browser storage, activity and retention

Browser storage keeps your sign-in session, account details, language and visitor and analytics session IDs. We use page visits, referrals, campaign information, device and browser details, approximate region and a hashed IP address to measure use. We also use network information to limit repeated requests. Visits and registration steps can be associated with an account and purchases. We also process invitations and optional survey answers. Sign-in and access logs may include IP addresses. Sign-in logs may also include a username or email address.

Google sign-in uses a secure, HTTP-only cookie and a one-time challenge valid for five minutes. The login session cache has a renewable seven-day lifetime. These timers do not delete your account. Account and Google link records have no automatic expiry in the sign-in service. There is no single retention period for all data. Projects, generation history, orders, logs, backups and copies held by service providers may be kept for different periods.

## Your choices and deletion requests

You can use password sign-in if you have a password. You can remove the connection in [your Google Account](https://myaccount.google.com/connections). Removing it, signing out or clearing browser storage does not delete the FrameTango account, its saved link or projects.

There is no self-service option to close an account or unlink Google in FrameTango. To request access, correction, unlinking or deletion of your account and related data, email [support@frametango.com](mailto:support@frametango.com). Identify your account and describe your request, including which data you want removed. Never send passwords, tokens or verification codes.

When your FrameTango account record is permanently deleted, its Google sign-in link is deleted with it. Closing registration, disabling the account or marking it for deletion without removing the record leaves the link in place. Deleting that link does not automatically erase projects, orders, logs, backups or copies held by other providers.

---

# FrameTango 隐私政策

**生效日期 · 2026-12-31 UTC**

本隐私政策适用于 `frametango.com` 和 `www.frametango.com` 上的 FrameTango AI 图像与视频画布。

## 使用 Google 登录

显示 Google 登录按钮时，浏览器会连接 Google。Google 可收到 IP 地址、网站来源等网络和浏览器信息。若你选择继续，Google 会通过浏览器向 FrameTango 发送带签名的身份令牌。我们检查签名、接收方、有效时间和一次性随机校验值，防止冒用。

我们通过 Google 账号标识（`sub`）查找账号，检查邮箱和验证状态，判断注册资格并避免重复建号。我们还会结合 Gmail 地址或 Google 托管域信息（`hd`），判断是否在本站将邮箱标记为已验证。令牌可能包含姓名或头像。登录服务不会将其复制到个人资料，也不会把 Google 原始令牌存入账号或绑定记录。此流程不申请读取 Gmail 邮件、通讯录或云端硬盘的权限。

当注册开放且你符合条件时，我们会创建账号，保存系统生成的用户名、随机密码的哈希值、邮箱、标准化邮箱及验证标记。为便于下次登录，我们将 Google 账号标识与站内用户编号、站点编号和绑定时间一起保存。后续登录按绑定标识查找账号，不会自动替换站内邮箱。已有账号不会仅凭邮箱相同而自动绑定，请先用原方式登录。

登录服务使用 Google 公开密钥验证令牌。登录过程中不会将令牌或 Google 账号标识发送给模型或支付服务商。通过 Google 注册时，该邮箱会成为账号邮箱。账号管理员可查看账号资料，申请重置密码时，发信服务商会收到该邮箱地址。

## 邮箱与防滥用验证

密码登录会核对用户名或邮箱及密码。邮箱注册会保存用户名、邮箱和密码哈希值。注册或重置密码时，Cloudflare Email Sending 会收到收件、发件及回复地址，以及含验证用途和一次性验证码的邮件内容。验证码五分钟内有效，服务器保存用于核验的带密钥摘要。重置密码会使已有登录会话失效。

启用 [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/) 后，登录、注册、申请验证码和重置密码均需人机验证。Cloudflare 会处理 IP 地址、浏览器和连接信息、站点标识及来源等信号，用于识别滥用并改进自动程序检测。我们向 Cloudflare 提交验证令牌，核对验证结果、站点和操作。验证失败可能阻止该次请求。

## 项目、分享和购买

为保存项目和运行你选择的工具，我们会处理提示词、上传素材、画布布局、设置、任务历史和结果。生成时，所选模型服务会收到提示词及必要的输入或素材链接。存储和分发服务商可能处理相关文件。受邀者或取得分享链接的人可能看到分享内容，发布后内容可能公开。

使用付费功能时，支付服务商会处理订单及支付信息。我们记录订单、支付状态、积分和消耗情况，用于管理余额及排查问题。联系客服时，我们会收到联系方式和你主动提供的内容。

## 浏览器存储、访问记录与保存期限

浏览器会保存登录会话、账号资料、语言偏好、访客及统计会话标识。我们使用访问页面、引荐来源、推广信息、设备与浏览器信息、大致地区和 IP 地址哈希值统计使用情况，也会使用网络信息限制频繁请求。访问和注册步骤可与账号及购买记录关联。我们也会处理邀请信息及自愿填写的问卷。登录及访问日志可能包含 IP 地址，登录日志还可能包含用户名或邮箱。

Google 登录使用有效期五分钟的安全 Cookie（脚本无法读取）及一次性随机校验值。登录会话缓存有效期为七天，可续期。这些计时结束不会删除账号。登录服务没有为账号与 Google 绑定记录设置自动到期时间。不同类型的数据没有统一的保存期限。项目、生成历史、订单、日志、备份和服务商保存的副本可能有不同的保留时间。

## 选择与删除请求

已设置密码时，你可以选择密码登录。你也可以到 [Google 账号的第三方连接页面](https://myaccount.google.com/connections) 移除连接。移除连接、退出登录或清理浏览器存储均不会删除 FrameTango 账号、站内绑定记录或项目。

FrameTango 目前没有自助注销账号或解除 Google 绑定的入口。如需查询、更正、解除绑定或申请删除账号及相关数据，请发邮件至 [support@frametango.com](mailto:support@frametango.com)，说明你的账号和具体请求。如申请删除，请指明希望删除的数据。请勿发送密码、令牌或验证码。

当 FrameTango 账号记录被永久删除时，对应的 Google 登录绑定会一并删除。关闭注册、封禁账号或仅将账号标记为已删除而保留记录时，绑定仍会保留。删除绑定不会自动清除项目、订单、日志、备份或其他服务商保留的副本。
