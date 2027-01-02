"""Send one verification message over QQ Mail's authenticated TLS endpoint."""
import json
import os
import re
import smtplib
import ssl
import stat
import sys
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

CONFIG = '/etc/columbina-sync/qq.json'
ACTIONS = {'signup': '注册账号', 'login': '登录账号', 'reset': '重置密码'}


def connect(config):
    account = config['email']
    if not re.fullmatch(r'[0-9]{5,12}@qq\.com', account):
        raise ValueError()
    tls = ssl.create_default_context()
    client = smtplib.SMTP_SSL('smtp.qq.com', 465, timeout=6, context=tls)
    try:
        client.login(account, config['authorization'])
        return client
    except Exception:
        client.close()
        raise


def deliver(config, request):
    email = request['email']
    code = request['code']
    action = ACTIONS[request['purpose']]
    if len(email) > 254 or not re.fullmatch(r'[-a-z0-9._+%]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+', email):
        raise ValueError()
    if not re.fullmatch(r'[0-9]{6}', code):
        raise ValueError()
    message = EmailMessage()
    message['From'] = config['email']
    message['To'] = email
    message['Subject'] = '桌宠 · ' + action + '验证码'
    message['Date'] = formatdate(localtime=True)
    message['Message-ID'] = make_msgid(domain='qq.com')
    message.set_content('你正在{}。验证码为 {}，10 分钟内有效，仅供本人使用。若非本人操作，请忽略此邮件。'.format(action, code),
                        charset='utf-8', cte='base64')
    client = connect(config)
    try:
        client.send_message(message, from_addr=config['email'], to_addrs=[email])
    finally:
        client.close()


if __name__ == '__main__':
    try:
        with open(CONFIG, 'r', encoding='utf-8') as f:
            meta = os.fstat(f.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_mode & 0o037:
                raise ValueError()
            settings = json.load(f)
        deliver(settings, json.loads(sys.stdin.buffer.read(4096)))
    except Exception:
        sys.exit(1)
