import { green, red, yellow, cyan, bold, dim, magenta } from 'colorette';
import { Candidate } from '../types/candidate.js';
import { PipelineExecutionResult } from '../gates/pipeline.js';

export class ConsoleReporter {
  public static printEvaluation(res: PipelineExecutionResult): void {
    const { candidate, passedGates, droppedAt, reason } = res;
    console.log('\n' + bold(cyan('═══════════════════════════════════════════════════════════')));
    console.log(bold(` Screening Target: ${candidate.address}`));
    if (candidate.name) {
      console.log(` Token: ${bold(green(candidate.name))} (${bold(cyan(candidate.symbol || ''))})`);
    }
    console.log(dim(` Source: ${candidate.discoverySource} | Time: ${candidate.createdAt}`));
    console.log(dim('───────────────────────────────────────────────────────────'));

    console.log(` Passed Gates: [${passedGates.map((g) => green(g)).join(' ➔ ')}]`);

    if (droppedAt) {
      console.log(` ${bold(red('✖ DROPPED AT:'))} ${bold(yellow(droppedAt))}`);
      console.log(` ${dim('Reason:')} ${reason}`);
    } else {
      const statusColor = candidate.status === 'PASSED' ? green : yellow;
      console.log(` Status: ${bold(statusColor(candidate.status))}`);
      console.log(` AgentID Confidence: ${bold(magenta(candidate.confidence))}`);
      console.log(` Risk Score: ${candidate.riskScore > 40 ? red(candidate.riskScore) : green(candidate.riskScore)}/100`);

      if (candidate.selectedMintFunction) {
        console.log(` Mint Function: ${bold(yellow(candidate.selectedMintFunction.signature))}`);
        console.log(` Is Free: ${candidate.selectedMintFunction.isFree ? bold(green('YES')) : red('NO')}`);
        if (!candidate.selectedMintFunction.isFree) {
          console.log(` Price: ${candidate.selectedMintFunction.priceBnb} BNB`);
        }
      }
      if (candidate.simulation?.estimatedGas) {
        console.log(` Estimated Gas: ${candidate.simulation.estimatedGas}`);
      }
      if (candidate.evidence) {
        console.log(dim(` Evidence: ${candidate.evidence.slice(0, 120)}...`));
      }
    }
    console.log(bold(cyan('═══════════════════════════════════════════════════════════\n')));
  }

  public static printCandidateTable(candidates: Candidate[]): void {
    if (candidates.length === 0) {
      console.log(yellow('\nNo qualified candidates found in database.\n'));
      return;
    }

    console.log('\n' + bold(green(`=== QUALIFIED AGENTID-GATED BEP20 CANDIDATES (${candidates.length}) ===`)));
    console.log(
      `${bold('Address'.padEnd(44))} ${bold('Name'.padEnd(14))} ${bold('Symbol'.padEnd(8))} ${bold('Conf'.padEnd(8))} ${bold('Risk'.padEnd(6))} ${bold('Free'.padEnd(6))} ${bold('Status'.padEnd(10))}`
    );
    console.log(''.padEnd(100, '─'));

    for (const c of candidates) {
      const free = c.selectedMintFunction?.isFree ? green('YES') : red('NO');
      const conf = c.confidence === 'HIGH' ? green('HIGH') : yellow(c.confidence);
      const risk = c.riskScore > 40 ? red(String(c.riskScore)) : green(String(c.riskScore));
      const status = c.status === 'PASSED' ? green(c.status) : yellow(c.status);

      console.log(
        `${c.address.padEnd(44)} ${(c.name || 'Unknown').slice(0, 13).padEnd(14)} ${(c.symbol || 'N/A').slice(0, 7).padEnd(8)} ${conf.padEnd(16)} ${risk.padEnd(14)} ${free.padEnd(14)} ${status}`
      );
    }
    console.log(''.padEnd(100, '─') + '\n');
  }
}
