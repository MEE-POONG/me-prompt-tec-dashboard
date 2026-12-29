const escape = (value: string) => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)

type AccountEmail = {
  title: string
  message: string
  detail: string
  secret?: string
  action?: { label: string; href: string }
}

export function accountEmail({ title, message, detail, secret, action }: AccountEmail) {
  const text = [title, message, secret, action && `${action.label}\n${action.href}`, detail, 'ME PROMPT TECNOLOGY · Digital Control Center']
    .filter(Boolean).join('\n\n')
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head>
<body style="margin:0;background:#0b1020;color:#eef1ff;font:16px/1.65 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0b1020"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#161c2f" style="max-width:560px;border:1px solid #343c59;border-radius:18px;overflow:hidden;color:#eef1ff">
<tr><td height="5" bgcolor="#8859e7" style="background:linear-gradient(90deg,#4bbbf0,#8859e7,#ef7240);font-size:0">&nbsp;</td></tr>
<tr><td style="padding:26px 28px 0"><strong style="color:#eef1ff;font-size:16px">ME PROMPT TECNOLOGY</strong><br><span style="color:#b8c3e1;font-size:13px">Digital Control Center</span></td></tr>
<tr><td style="padding:22px 28px 30px"><h1 style="margin:0 0 12px;color:#eef1ff;font-size:24px;line-height:1.4">${escape(title)}</h1>
<p style="margin:0 0 18px;color:#dce3f7">${escape(message)}</p>
${secret ? `<p style="margin:0 0 20px;padding:12px 16px;background:#0b1020;border:1px solid #424c72;border-radius:8px;color:#eef1ff;font:17px/1.5 monospace;overflow-wrap:anywhere">${escape(secret)}</p>` : ''}
${action ? `<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#6947c7" style="border-radius:8px"><a href="${escape(action.href)}" style="display:inline-block;padding:11px 18px;color:#ffffff;text-decoration:none;font-weight:bold">${escape(action.label)}</a></td></tr></table>` : ''}
<p style="margin:20px 0 0;color:#b8c3e1;font-size:14px">${escape(detail)}</p></td></tr></table>
</td></tr></table></body></html>`
  return { subject: 'ME PROMPT TEC · ' + title, text, html }
}
