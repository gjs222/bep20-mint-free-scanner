import { Candidate } from '../types/candidate.js';

export class TelegramNotifier {
  private botToken: string;
  private chatId: string;

  constructor(botToken: string, chatId: string) {
    this.botToken = botToken;
    this.chatId = chatId;
  }

  public isConfigured(): boolean {
    return Boolean(this.botToken && this.chatId);
  }

  public async notify(candidate: Candidate, isStatusChange = false): Promise<boolean> {
    if (!this.isConfigured()) return false;

    const bscscanUrl = `https://bscscan.com/address/${candidate.address}`;
    const statusEmoji = candidate.status === 'PASSED' ? '🟢 [ACTIVE MINT]' : '🟡 [INACTIVE MINT]';
    const freeText = candidate.selectedMintFunction?.isFree
      ? '🎉 FREE MINT (0 BNB)'
      : `💰 ${candidate.selectedMintFunction?.priceBnb || '0'} BNB`;

    const text = `
${statusEmoji} <b>${candidate.name || 'Unknown'} (${candidate.symbol || 'N/A'})</b>
${isStatusChange ? '<i>(Status Update)</i>\n' : ''}
📍 <b>Address:</b> <code>${candidate.address}</code>
🔍 <b>BscScan:</b> <a href="${bscscanUrl}">View on Explorer</a>

⚡ <b>Mint Function:</b> <code>${candidate.selectedMintFunction?.signature || 'N/A'}</code>
🏷️ <b>Price:</b> ${freeText}
🛡️ <b>AgentID Gating:</b> <code>${candidate.confidence}</code>
⚠️ <b>Risk Score:</b> <b>${candidate.riskScore}/100</b>
⛽ <b>Est Gas:</b> <code>${candidate.simulation?.estimatedGas || 'N/A'}</code>
${candidate.evidence ? `📝 <b>Evidence:</b> <i>${candidate.evidence.slice(0, 150)}</i>` : ''}
`.trim();

    const url = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
