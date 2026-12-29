export function reportToMarkdown(report) {
  if (!report) return '# LabWatch report not available\n';
  const lines = [];
  lines.push(`# LabWatch Competency Report — ${report.scenario?.title || 'Simulated Shift'}`);
  lines.push('');
  lines.push(`- **Learner:** ${report.learnerName || 'Guest learner'}`);
  lines.push(`- **Scenario:** ${report.scenario?.order || ''} · ${report.scenario?.shortTitle || ''}`);
  lines.push(`- **Mode:** ${report.scenario?.variant || ''}`);
  lines.push(`- **Session:** ${report.sessionId}`);
  lines.push(`- **Generated:** ${report.generatedAt}`);
  lines.push(`- **Outcome:** ${report.status === 'completed' ? 'Completed' : 'In progress'} · Score **${report.score}/100** · ${report.grade}`);
  lines.push(`- **Duration:** ${report.durationLabel}`);
  lines.push(`- **Safety status:** ${report.safetyStatus}`);
  lines.push('');
  lines.push(`> ${report.disclaimer}`);
  lines.push('');
  lines.push('## Competency profile');
  lines.push('| Competency | Earned | Available | Percent |');
  lines.push('|---|---:|---:|---:|');
  for (const c of report.competencies || []) lines.push(`| ${c.name} | ${c.earned} | ${c.max} | ${c.pct}% |`);
  lines.push('');
  lines.push('## Strengths');
  for (const s of report.strengths || []) lines.push(`- ${s}`);
  if (!(report.strengths || []).length) lines.push('- No strengths were scored above the threshold in this run.');
  lines.push('');
  lines.push('## Gaps and safety events');
  for (const g of report.gaps || []) lines.push(`- ${g}`);
  lines.push('');
  if ((report.safetyFlags || []).length) {
    lines.push('## Safety-critical events recorded');
    for (const f of report.safetyFlags) lines.push(`- **${f.label}** (${f.flag}) at ${f.at}`);
    lines.push('');
    lines.push('The deterministic simulator blocked every unsafe release attempt listed above. A blocked attempt is still recorded as a safety event and requires educator review.');
    lines.push('');
  }
  lines.push('## Structured handover (SBAR)');
  lines.push(`**Situation:** ${report.handover?.situation || ''}`);
  lines.push('');
  lines.push(`**Background:** ${report.handover?.background || ''}`);
  lines.push('');
  lines.push(`**Assessment:** ${report.handover?.assessment || ''}`);
  lines.push('');
  lines.push(`**Actions taken:** ${report.handover?.actionsTaken || ''}`);
  lines.push('');
  lines.push(`**Pending / escalation:** ${report.handover?.pending || ''} ${report.handover?.escalation || ''}`);
  lines.push('');
  lines.push('## Completed required steps');
  for (const s of report.completedSteps || []) lines.push(`- [${s.done ? 'x' : ' '}] ${s.label} (${s.actionId})`);
  lines.push('');
  lines.push('## Evidence used');
  for (const e of report.evidenceUsed || []) {
    lines.push(`- **${e.title}**${e.version ? ` — version ${e.version}` : ''} · ${e.kind} · backend: ${e.backend} · status: ${e.status}`);
  }
  if (!(report.evidenceUsed || []).length) lines.push('- No evidence recorded.');
  lines.push('');
  if (report.releasedResult) {
    lines.push('## Released simulated result');
    lines.push(`- ${report.releasedResult.test} · accession ${report.releasedResult.accession} · released ${report.releasedResult.releasedAt}`);
    lines.push(`- ${report.releasedResult.values}`);
    lines.push(`- ${report.releasedResult.note}`);
    lines.push('');
  }
  lines.push('## Incident timeline');
  for (const t of report.timeline || []) lines.push(`- **${t.clock}** — ${t.title}: ${t.detail}`);
  lines.push('');
  lines.push('## Decision log');
  for (const d of report.decisionLog || []) lines.push(`- ${d.ok ? 'APPLIED' : 'BLOCKED'} **${d.action}**${d.penalty ? ` (−${d.penalty} points)` : ''}: ${d.feedback}`);
  lines.push('');
  lines.push('## Recommended next steps');
  for (const n of report.nextSteps || []) lines.push(`- ${n}`);
  lines.push('');
  lines.push(`*${report.generatedBy}. This is an educational simulated assessment, not a clinical certification.*`);
  return lines.join('\n');
}
