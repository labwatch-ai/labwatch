// Lightweight, dependency-free text processing for retrieval and evaluation.

const STOPWORDS = new Set(`
a an the and or but if then than so of in on at to for from by with without into over under
is are was were be been being do does did doing have has had having can could should would may might must
this that these those it its they them their there here we our you your i me my he she his her as not no nor
about across after against along among around before behind below beneath beside between beyond during except
inside outside since through throughout toward under until upon within without per via etc fires fired
`.trim().split(/\s+/));

export const SYNONYMS = {
  cbc: ['complete', 'blood', 'count', 'hemogram', 'haemogram', 'fbc', 'wbc', 'rbc', 'hemoglobin', 'platelet'],
  fbc: ['cbc', 'complete', 'blood', 'count'],
  hgb: ['hemoglobin', 'haemoglobin', 'anaemia', 'anemia'],
  hb: ['hemoglobin', 'haemoglobin', 'anaemia', 'anemia'],
  wbc: ['leukocyte', 'white', 'cell', 'count', 'neutrophil', 'lymphocyte'],
  rbc: ['erythrocyte', 'red', 'cell', 'count'],
  plt: ['platelet', 'thrombocyte'],
  mcv: ['mean', 'corpuscular', 'volume', 'indices', 'red', 'cell'],
  rdw: ['red', 'cell', 'distribution', 'width', 'anisocytosis'],
  qc: ['quality', 'control', 'westgard', 'levey', 'jennings', 'internal', 'iqc'],
  iqc: ['quality', 'control', 'internal', 'westgard'],
  eqa: ['external', 'quality', 'assessment', 'proficiency', 'pt'],
  pt: ['prothrombin', 'time', 'inr', 'coagulation'],
  inr: ['prothrombin', 'time', 'coagulation', 'warfarin'],
  ptt: ['partial', 'thromboplastin', 'time', 'aptt', 'coagulation'],
  aptt: ['partial', 'thromboplastin', 'time', 'ptt', 'coagulation'],
  dvt: ['thrombosis', 'coagulation', 'd-dimer'],
  hi: ['hemolysis', 'haemolysis', 'index', 'interference', 'hemolyzed'],
  hil: ['hemolysis', 'icterus', 'lipemia', 'interference', 'index'],
  hemolysis: ['haemolysis', 'hemolyzed', 'haemolyzed', 'potassium', 'pseudohyperkalemia'],
  id: ['identification', 'identity', 'patient', 'two', 'identifiers', 'mismatch'],
  mislabel: ['mislabelled', 'mismatch', 'identification', 'label', 'specimen'],
  abo: ['blood', 'group', 'forward', 'reverse', 'type', 'typing'],
  rhd: ['rh', 'd', 'antigen', 'blood', 'type'],
  antibody: ['antibodies', 'screen', 'panel', 'crossmatch', 'transfusion'],
  crossmatch: ['compatibility', 'antibody', 'transfusion', 'blood'],
  tranfusion: ['transfusion', 'blood', 'reaction'],
  transfusion: ['blood', 'reaction', 'component', 'antibody', 'crossmatch'],
  ua: ['urinalysis', 'urine', 'dipstick', 'sediment', 'microscopy'],
  urine: ['urinalysis', 'dipstick', 'sediment', 'culture'],
  csf: ['cerebrospinal', 'fluid', 'cell', 'count', 'differential'],
  pcr: ['molecular', 'amplification', 'nucleic', 'dna', 'rna'],
  qpcr: ['pcr', 'real', 'time', 'amplification', 'cycle', 'threshold'],
  ngs: ['next', 'generation', 'sequencing', 'variant'],
  hla: ['human', 'leukocyte', 'antigen', 'transplant', 'immunology'],
  elisa: ['enzyme', 'linked', 'immunosorbent', 'assay', 'serology'],
  ana: ['antinuclear', 'antibody', 'autoimmune'],
  aso: ['antistreptolysin', 'o', 'serology'],
  esr: ['erythrocyte', 'sedimentation', 'rate', 'inflammation'],
  crp: ['c-reactive', 'protein', 'inflammation'],
  ast: ['aspartate', 'aminotransferase', 'liver'],
  alt: ['alanine', 'aminotransferase', 'liver'],
  alp: ['alkaline', 'phosphatase', 'liver', 'bone'],
  ggt: ['gamma', 'glutamyl', 'transferase', 'liver'],
  egfr: ['estimated', 'glomerular', 'filtration', 'rate', 'creatinine', 'renal'],
  bun: ['blood', 'urea', 'nitrogen', 'renal'],
  tsat: ['transferrin', 'saturation', 'iron'],
  hba1c: ['glycated', 'hemoglobin', 'a1c', 'diabetes', 'glucose'],
  tsh: ['thyroid', 'stimulating', 'hormone', 'thyroid'],
  ft4: ['free', 'thyroxine', 't4', 'thyroid'],
  troponin: ['cardiac', 'marker', 'myocardial', 'infarction'],
  phlebotomy: ['venipuncture', 'order', 'draw', 'specimen', 'collection'],
  order: ['draw', 'phlebotomy', 'collection', 'anticoagulant'],
  draw: ['order', 'phlebotomy', 'collection'],
  hemolyzed: ['hemolysis', 'haemolysis', 'interference', 'potassium'],
  esbl: ['beta', 'lactamase', 'resistance', 'gram', 'negative'],
  mrsa: ['methicillin', 'resistant', 'staphylococcus', 'aureus'],
  astm: ['antimicrobial', 'susceptibility', 'testing', 'mic'],
  clsi: ['breakpoint', 'susceptibility', 'standard'],
  malaria: ['plasmodium', 'parasite', 'smear', 'mosquito'],
  blood: ['hematology', 'specimen', 'transfusion', 'culture', 'collection'],
  biosafety: ['biosafety', 'containment', 'risk', 'ppe', 'waste'],
  ppe: ['personal', 'protective', 'equipment', 'biosafety'],
  cap: ['accreditation', 'college', 'american', 'pathologists', 'inspection'],
  clia: ['regulatory', 'laboratory', 'improvement', 'amendments', 'certification'],
  iso: ['15189', 'accreditation', 'quality', 'management'],
  sbar: ['situation', 'background', 'assessment', 'recommendation', 'handover'],
  pipette: ['pipetting', 'calibration', 'volume', 'verification'],
  centrifuge: ['centrifugation', 'balance', 'rpm', 'rcf', 'rotor'],
  gel: ['electrophoresis', 'serum', 'protein', 'monoclonal'],
  coag: ['coagulation', 'pt', 'inr', 'aptt', 'fibrinogen', 'd-dimer'],
  chemistry: ['clinical', 'chemistry', 'analyte', 'assay', 'spectrophotometry'],
  endocrine: ['hormone', 'thyroid', 'cortisol', 'insulin', 'assay'],
  molecular: ['pcr', 'qpcr', 'ngs', 'sequencing', 'nucleic', 'genetics'],
  microbiology: ['culture', 'gram', 'stain', 'organism', 'bacteria', 'antibiotic'],
  parasitology: ['parasite', 'malaria', 'ova', 'ova', 'microscopy'],
  urinalysis: ['urine', 'dipstick', 'sediment', 'microscopy'],
  '1-3s': ['westgard', 'rule', 'rejection', 'quality', 'control', 'qc'],
  '2-2s': ['westgard', 'rule', 'rejection', 'quality', 'control', 'qc'],
  '1-2s': ['westgard', 'warning', 'rule', 'quality', 'control', 'qc'],
  '10x': ['rule', 'shift', 'westgard', 'quality', 'control'],
  delta: ['check', 'previous', 'comparison', 'result', 'change'],
  critical: ['result', 'notification', 'escalation', 'urgency', 'panic'],
  recollection: ['recollect', 'redraw', 'repeat', 'specimen', 'identity'],
  recollect: ['recollection', 'redraw', 'repeat', 'specimen', 'identity'],
  interference: ['hemolysis', 'lipemia', 'icterus', 'hil', 'assay'],
  pseudohyperkalemia: ['hemolysis', 'potassium', 'interference', 'falsely', 'elevated'],
  verification: ['validation', 'method', 'comparison', 'precision', 'accuracy'],
  validation: ['verification', 'method', 'comparison', 'precision', 'accuracy'],
  informed: ['consent', 'ethics', 'genetic', 'privacy'],
  privacy: ['confidentiality', 'hipaa', 'consent', 'data', 'ethics'],
  root: ['cause', 'rca', 'investigation', 'corrective', 'preventive'],
  corrective: ['action', 'capa', 'root', 'cause', 'nonconformance'],
};

const IRREGULAR = {
  indices: 'index',
  analyses: 'analysis',
  diagnoses: 'diagnosis',
  criteria: 'criterion',
  bacteria: 'bacterium',
  sera: 'serum',
  formulae: 'formula',
  phenomena: 'phenomenon',
};

export function stem(word) {
  let w = String(word ?? '').toLowerCase();
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) w = w.slice(0, -1);
  if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ied') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
  if (w.endsWith('ly') && w.length > 5) w = w.slice(0, -2);
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
  return w;
}

export function tokenize(text, { keepStopwords = false } = {}) {
  const raw = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-z0-9]+(?:[-'][a-z0-9]+)*/g) || [];
  const out = [];
  for (const t of raw) {
    if (!/\d/.test(t) && STOPWORDS.has(t) && !keepStopwords) continue;
    if (t.length < 2 && !/\d/.test(t)) continue;
    out.push(stem(t));
  }
  return out;
}

export function expandQuery(tokens) {
  const expanded = [...tokens];
  const seen = new Set(tokens);
  for (const t of tokens) {
    const extra = SYNONYMS[t] || SYNONYMS[IRREGULAR[t]] || null;
    if (!extra) continue;
    for (const e of extra) {
      const s = stem(e);
      if (!seen.has(s)) {
        seen.add(s);
        expanded.push(s);
      }
    }
  }
  return expanded;
}

export function contentTokens(text) {
  return tokenize(text);
}

export function makeSnippet(text, tokens, maxLen = 380) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  const lower = clean.toLowerCase();
  let pos = -1;
  for (const t of tokens) {
    if (!t || t.length < 3) continue;
    pos = lower.indexOf(t);
    if (pos >= 0) break;
  }
  if (pos < 0) return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
  const start = Math.max(0, pos - Math.floor(maxLen * 0.35));
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}
