"""초대 메일 전송. 토큰·SMTP 비밀번호는 로그/DB에 저장하지 않음."""
import os
import smtplib
import ssl
from email.message import EmailMessage


def deliver_invitation(recipient, link, *, demo=False):
    # 개발 화면은 실수로 실제 수신자에게 메일을 보내지 않음.
    if demo:
        return 'copy_link'
    host,user,password,sender=(os.getenv(k,'') for k in
        ('OPAL_SMTP_HOST','OPAL_SMTP_USER','OPAL_SMTP_PASSWORD','OPAL_MAIL_FROM'))
    if not all((host,user,password,sender)):
        return 'not_configured'
    try:
        mode=os.getenv('OPAL_SMTP_SECURITY','starttls')
        if mode not in ('ssl','starttls'): return 'failed'
        port=int(os.getenv('OPAL_SMTP_PORT','465' if mode=='ssl' else '587'))
        message=EmailMessage()
        message['From']=sender
        message['To']=recipient
        message['Subject']='[OPAL Hire] 공고 담당자 초대'
        message.set_content('공고 담당자로 초대되었습니다.\n\n초대받은 이메일로 가입 또는 로그인한 뒤 아래 링크에서 수락해 주세요.\n'+link+'\n\n링크는 72시간 동안 유효합니다. 요청하지 않은 초대는 무시해 주세요.')
        context=ssl.create_default_context()
        connection=smtplib.SMTP_SSL(host,port,timeout=15,context=context) if mode=='ssl' else smtplib.SMTP(host,port,timeout=15)
        with connection as smtp:
            if mode=='starttls':
                smtp.ehlo()
                smtp.starttls(context=context)
                smtp.ehlo()
            smtp.login(user,password)
            refused=smtp.send_message(message)
            if refused: return 'failed'
        return 'sent'
    except (OSError,smtplib.SMTPException,ValueError):
        return 'failed'
