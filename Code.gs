/**
 * 問い合わせフォーム自動対応システム v1.0
 *
 * Google Forms → 顧客へ自動返信 → Slack通知 → スプレッドシート記録 → 未対応リマインダー
 * セットアップは setupTriggers() を1回手動実行するだけ。
 */

// ★ 設定（ここだけ触ればOK）
const CONFIG = {
  senderName:   'サポートチーム',
  replySubject: '【受付完了】お問い合わせありがとうございます',
  adminEmail:   'admin@example.com',   // 空文字で無効
  slackWebhookUrl: '',                  // 空文字で無効

  sheetName: '問い合わせ',

  // フォームの質問順に合わせて変更
  columns: {
    timestamp: 1,
    name:      2,
    email:     3,
    subject:   4,
    body:      5,
    status:    6,  // 自動入力
    id:        7,  // 自動入力
  },

  status: {
    NEW:         '未対応',
    IN_PROGRESS: '対応中',
    DONE:        '完了',
  },

  reminderThresholdHours: 24,
};


/**
 * フォーム送信時のエントリポイント。
 * 返信・Slack・シート記録を独立して実行し、どれかが落ちても残りは続行する。
 */
function onFormSubmit(e) {
  const responses = e.values;

  const inquiry = {
    timestamp: responses[CONFIG.columns.timestamp - 1],
    name:      responses[CONFIG.columns.name      - 1],
    email:     responses[CONFIG.columns.email     - 1],
    subject:   responses[CONFIG.columns.subject   - 1],
    body:      responses[CONFIG.columns.body      - 1],
    id:        generateId(),
  };

  console.log(`受信: ${inquiry.id} / ${inquiry.email}`);

  try {
    sendAutoReply(inquiry);
  } catch (err) {
    console.error('自動返信失敗:', err.message);
    sendAdminAlert(inquiry, err);
  }

  try {
    if (CONFIG.slackWebhookUrl) notifySlack(inquiry);
  } catch (err) {
    console.error('Slack通知失敗:', err.message);
  }

  try {
    recordToSheet(inquiry);
  } catch (err) {
    console.error('シート記録失敗:', err.message);
    sendAdminAlert(inquiry, err);
  }
}


function sendAutoReply(inquiry) {
  GmailApp.sendEmail(inquiry.email, CONFIG.replySubject, '', {
    name:     CONFIG.senderName,
    htmlBody: buildReplyHtml(inquiry),
  });
  console.log(`返信送信: ${inquiry.email}`);
}

/**
 * 返信メールのHTML。
 * インラインCSS + テーブルレイアウトでどのメールクライアントでも崩れない構成にしている。
 */
function buildReplyHtml(inquiry) {
  return `<!DOCTYPE html>
<html lang="ja">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:'Helvetica Neue',Arial,sans-serif;color:#333;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

        <tr>
          <td style="background:#2563EB;padding:28px 32px;border-radius:8px 8px 0 0;">
            <h1 style="margin:0;color:#fff;font-size:20px;font-weight:700;">お問い合わせを受け付けました</h1>
          </td>
        </tr>

        <tr>
          <td style="background:#fff;padding:32px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">
            <p style="margin:0 0 20px;">${escapeHtml(inquiry.name)} 様</p>
            <p style="margin:0 0 24px;line-height:1.7;">
              この度はお問い合わせいただきありがとうございます。<br>
              内容を確認のうえ、担当者より順次ご連絡いたします。
            </p>

            <table width="100%" cellpadding="0" cellspacing="0"
                   style="border-collapse:collapse;margin-bottom:28px;">
              <tr>
                <td style="background:#EFF6FF;padding:10px 14px;font-weight:700;
                           border:1px solid #BFDBFE;width:28%;font-size:13px;">受付番号</td>
                <td style="padding:10px 14px;border:1px solid #BFDBFE;
                           font-family:monospace;letter-spacing:.05em;">${escapeHtml(inquiry.id)}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;font-weight:700;border:1px solid #e2e8f0;font-size:13px;">件名</td>
                <td style="padding:10px 14px;border:1px solid #e2e8f0;">${escapeHtml(inquiry.subject)}</td>
              </tr>
              <tr>
                <td style="background:#f8fafc;padding:10px 14px;font-weight:700;
                           border:1px solid #e2e8f0;font-size:13px;vertical-align:top;">内容</td>
                <td style="background:#f8fafc;padding:10px 14px;border:1px solid #e2e8f0;
                           white-space:pre-wrap;line-height:1.7;">${escapeHtml(inquiry.body)}</td>
              </tr>
            </table>

            <p style="margin:0;color:#64748b;font-size:12px;line-height:1.8;
                      border-top:1px solid #e2e8f0;padding-top:16px;">
              ※ このメールは自動送信されています。返信はお控えください。<br>
              ※ お問い合わせの際は受付番号をお知らせください。
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}


function notifySlack(inquiry) {
  const payload = {
    text: ':mailbox_with_mail: 新規問い合わせが届きました',
    attachments: [{
      color: '#2563EB',
      fields: [
        { title: '受付番号', value: `\`${inquiry.id}\``, short: true },
        { title: '件名',     value: inquiry.subject,     short: true },
        { title: 'お名前',   value: inquiry.name,         short: true },
        { title: 'メール',   value: inquiry.email,        short: true },
        { title: '内容',
          value: inquiry.body.length > 200 ? inquiry.body.slice(0, 200) + '…' : inquiry.body,
          short: false },
      ],
      footer: inquiry.timestamp,
    }],
  };

  const res = UrlFetchApp.fetch(CONFIG.slackWebhookUrl, {
    method:             'POST',
    contentType:        'application/json',
    payload:            JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  if (res.getResponseCode() !== 200) {
    throw new Error(`Slack ${res.getResponseCode()}: ${res.getContentText()}`);
  }
}


function recordToSheet(inquiry) {
  const ss    = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.sheetName) || initSheet(ss);

  const row = new Array(Object.keys(CONFIG.columns).length).fill('');
  row[CONFIG.columns.timestamp - 1] = inquiry.timestamp;
  row[CONFIG.columns.name      - 1] = inquiry.name;
  row[CONFIG.columns.email     - 1] = inquiry.email;
  row[CONFIG.columns.subject   - 1] = inquiry.subject;
  row[CONFIG.columns.body      - 1] = inquiry.body;
  row[CONFIG.columns.status    - 1] = CONFIG.status.NEW;
  row[CONFIG.columns.id        - 1] = inquiry.id;

  sheet.appendRow(row);

  // 未対応行を黄色でハイライト
  const last = sheet.getLastRow();
  sheet.getRange(last, CONFIG.columns.status, 1, 1).setBackground('#FEF9C3');

  console.log(`シート記録: 行${last} / ${inquiry.id}`);
}

function initSheet(ss) {
  const sheet = ss.insertSheet(CONFIG.sheetName);
  const labels = {
    timestamp: '受付日時', name: 'お名前', email: 'メールアドレス',
    subject: '件名', body: 'お問い合わせ内容', status: 'ステータス', id: '受付番号',
  };

  const headers = Object.keys(CONFIG.columns).map(k => labels[k] || k);
  sheet.appendRow(headers);
  sheet.getRange(1, 1, 1, headers.length)
    .setBackground('#2563EB').setFontColor('#fff').setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(CONFIG.columns.body, 300);

  return sheet;
}


// 24時間以上未対応の案件を毎朝9時にリマインド（setupTriggers で登録）
function sendDailyReminder() {
  if (!CONFIG.adminEmail) return;

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.sheetName);
  if (!sheet || sheet.getLastRow() < 2) return;

  const threshold = CONFIG.reminderThresholdHours * 3_600_000;
  const now       = Date.now();

  const pending = sheet.getDataRange().getValues().slice(1).filter(row => {
    return row[CONFIG.columns.status - 1] === CONFIG.status.NEW
        && now - new Date(row[CONFIG.columns.timestamp - 1]).getTime() > threshold;
  });

  if (!pending.length) return;

  const list = pending.map(row =>
    `• [${row[CONFIG.columns.id - 1]}] ${row[CONFIG.columns.name - 1]} — ${row[CONFIG.columns.subject - 1]}`
  ).join('\n');

  GmailApp.sendEmail(
    CONFIG.adminEmail,
    `【要対応】未対応の問い合わせが ${pending.length} 件あります`,
    `${CONFIG.reminderThresholdHours}時間以上未対応です。\n\n${list}\n\nスプレッドシートを確認してください。`,
    { name: 'お問い合わせ管理システム' }
  );

  console.log(`リマインダー送信: ${pending.length}件`);
}

function sendAdminAlert(inquiry, err) {
  if (!CONFIG.adminEmail) return;
  try {
    const subject = inquiry
      ? `[エラー] ${inquiry.id} の処理に失敗しました`
      : '[エラー] フォーム処理でエラーが発生しました';
    GmailApp.sendEmail(CONFIG.adminEmail, subject, String(err.stack || err));
  } catch (_) {}
}


// 受付番号生成（例: INQ-20260723-A3F2）
function generateId() {
  const date   = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `INQ-${date}-${suffix}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}


// 初回だけ手動実行 → フォームトリガー＋日次リマインダーを登録
function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('sendDailyReminder')
    .timeBased().atHour(9).everyDays(1).inTimezone('Asia/Tokyo').create();

  SpreadsheetApp.getUi().alert('セットアップ完了！\nフォームトリガーと日次リマインダーを登録しました。');
}

// 動作確認用（実フォームなしで全機能をテストできる）
function testRun() {
  const me = Session.getActiveUser().getEmail();
  const inquiry = {
    timestamp: Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'),
    name:      'テスト 太郎',
    email:     me,
    subject:   '動作確認のテストお問い合わせ',
    body:      'これはテスト送信です。\n自動返信・シート記録が正常に動くか確認しています。',
    id:        generateId(),
  };

  console.log('テスト開始:', inquiry.id);
  onFormSubmit({ values: Object.values(inquiry) });
  SpreadsheetApp.getUi().alert(`テスト完了\n受付番号: ${inquiry.id}\n返信先: ${me}`);
}
