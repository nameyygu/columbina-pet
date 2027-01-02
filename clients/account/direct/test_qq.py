import unittest
from unittest.mock import patch
import qq


class Delivery(unittest.TestCase):
    config = {'email': '12345678@qq.com', 'authorization': 'fixture'}
    request = {'purpose': 'signup', 'email': 'tester@example.org', 'code': '003012'}

    @patch('qq.smtplib.SMTP_SSL')
    def test_send(self, smtp):
        for purpose, label in qq.ACTIONS.items():
            qq.deliver(self.config, dict(self.request, purpose=purpose))
            self.assertEqual(smtp.call_args[0], ('smtp.qq.com', 465))
            self.assertTrue(smtp.call_args[1]['context'].check_hostname)
            client = smtp.return_value
            client.login.assert_called_with('12345678@qq.com', 'fixture')
            msg = client.send_message.call_args[0][0]
            self.assertEqual(str(msg['To']), 'tester@example.org')
            self.assertIn(label, msg['Subject'])
            self.assertIn('003012', msg.get_content())
            self.assertNotIn('fixture', msg.as_string())
            client.close.assert_called()

    @patch('qq.smtplib.SMTP_SSL')
    def test_reject_unexpected_data(self, smtp):
        for fields in ({'email': 'a@example.org\r\nBcc: b@example.org'}, {'code': '12'}, {'purpose': 'message'}):
            with self.assertRaises((KeyError, ValueError)):
                qq.deliver(self.config, dict(self.request, **fields))
        smtp.assert_not_called()


if __name__ == '__main__':
    unittest.main()
