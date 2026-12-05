import { Candidate } from '../types/candidate.js';

export class DiscordNotifier {
  private webhookUrl: string;

  constructor(webhookUrl: string) {
    this.webhookUrl = webhookUrl;
  }

  public isConfigured(): boolean {
    return Boolean(this.webhookUrl && this.webhookUrl.startsWith('https://discord.com/api/webhooks/'));
  }

  public async notify(candidate: Candidate): Promise<boolean> {
    if (!this.isConfigured()) return false;

    const bscscanUrl = `https://bscscan.com/address/${candidate.address}`;
    const color = candidate.status === 'PASSED' ? 0x22c55e : 0xeab308; // green or yellow

    const embed = {
      title: `${candidate.name || 'Unknown'} (${candidate.symbol || 'N/A'})`,
      url: bscscanUrl,
      description: `New BEP20 contract with AgentID gated mint detected!`,
      color,
      fields: [
        { name: 'Address', value: `\`${candidate.address}\``, inline: false },
        { name: 'Mint Function', value: `\`${candidate.selectedMintFunction?.signature || 'N/A'}\``, inline: true },
        { name: 'Free Mint', value: candidate.selectedMintFunction?.isFree ? 'Yes' : 'No', inline: true },
        { name: 'Price', value: `${candidate.selectedMintFunction?.priceBnb || '0'} BNB`, inline: true },
        { name: 'AgentID Confidence', value: candidate.confidence, inline: true },
        { name: 'Risk Score', value: `${candidate.riskScore}/100`, inline: true },
        { name: 'Est. Gas', value: candidate.simulation?.estimatedGas || 'N/A', inline: true },
      ],
      footer: { text: `BSC Screener • ${new Date().toLocaleTimeString()}` },
    };

    try {
      const res = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
