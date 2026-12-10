import { rankedRegion } from './regional-ranking.js';
const el = (id) => document.getElementById(id);
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const matchLabels = {
  named: 'Named anatomical match',
  related: 'Related area · approximate',
  broader: 'Broader region · approximate',
  unmapped: 'No regional match',
};

export function queryRegion(data, name, category = 'all') {
  const region = data.regions[name];
  if (!region) return [];
  return region.records.filter(
    (record) =>
      record.detected &&
      (category === 'all' ||
        (category === 'unlisted'
          ? !data.genes[record.gene].inPaperTable
          : Boolean(data.genes[record.gene].pathways[category]))),
  );
}

export class ExpressionPanel {
  constructor(data, models, onSelect, ranking) {
    this.data = data;
    this.models = models;
    this.onSelect = onSelect;
    this.ranking = ranking;
    this.regionName = null;
    this.category = 'all';
    this.gene = '';
    this.locked = false;
    el('pathwayFilter').onchange = () => {
      this.category = el('pathwayFilter').value;
      this.render();
    };
    el('geneSelect').onchange = () => this.selectGene(el('geneSelect').value);
    for (const [value, label] of Object.entries(data.categories)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label + ' network';
      el('pathwayFilter').append(option);
    }
    const unlisted = document.createElement('option');
    unlisted.value = 'unlisted';
    unlisted.textContent = 'Not listed in Table 1';
    el('pathwayFilter').append(unlisted);
  }
  get region() {
    return this.data.regions[this.regionName] || null;
  }
  get records() {
    return rankedRegion(this.data, this.ranking, this.regionName, this.category);
  }
  get currentRecord() {
    return this.region?.records.find((row) => row.gene === this.gene) || null;
  }
  setRegion(name) {
    if (name !== this.regionName) this.gene = '';
    this.regionName = name;
    this.render();
  }
  setLocked(value) {
    this.locked = value;
    el('pathwayFilter').disabled = value;
    el('geneSelect').disabled = value || !this.records.length;
    el('geneList')
      .querySelectorAll('button')
      .forEach((button) => (button.disabled = value));
  }
  selectGene(gene) {
    if (this.locked || !this.records.some((row) => row.gene === gene)) return;
    this.gene = gene;
    el('geneSelect').value = gene;
    el('geneList')
      .querySelectorAll('button')
      .forEach((button) =>
        button.setAttribute('aria-pressed', String(button.dataset.gene === gene)),
      );
    this.onSelect(gene);
    this.renderEvidence();
  }
  render() {
    const region = this.region,
      records = this.records;
    const total = this.ranking.regions[this.regionName]?.eligibleCount || 0;
    el('proteinCount').textContent = records.length + ' SHOWN';
    el('geneListCount').textContent =
      `${records.length} candidates · ${total} qualify among 20 genes`;
    el('geneListNote').textContent =
      'Ranked by regional RNA enrichment · SFARI evidence levels 1–2.';
    el('sourceStudy').textContent = region?.dataset
      ? (region.dataset === 'pfc' ? 'HPA prefrontal study' : 'HPA human brain study') +
        (region.match !== 'named' ? ' · ' + region.areas.join('; ') : '') +
        ' · same source values for both hemispheres'
      : 'No source RNA assigned';
    el('geneListTitle').textContent = 'Regional candidates';
    el('mappingBadge').textContent = matchLabels[region?.match || 'unmapped'];
    el('mappingBadge').dataset.match = region?.match || 'unmapped';
    el('mappingDetails').replaceChildren();
    if (region?.dataset) {
      const study = this.data.studies[region.dataset];
      const p = document.createElement('p');
      p.textContent = study.label + ' · gene-level RNA-seq · HPA ' + this.data.hpaVersion;
      el('mappingDetails').append(p);
      const area = document.createElement('p');
      area.textContent = 'Measured source: ' + region.areas.join('; ');
      el('mappingDetails').append(area);
      const note = document.createElement('p');
      note.textContent =
        region.rationale +
        ' Values are not side specific and were not measured in this BigBrain specimen.';
      el('mappingDetails').append(note);
    } else {
      const p = document.createElement('p');
      p.textContent = region?.rationale || 'Choose a labeled cortical region to see its evidence.';
      el('mappingDetails').append(p);
    }
    const methods = document.createElement('a');
    methods.href = 'methods.html#human';
    methods.target = '_blank';
    methods.rel = 'noreferrer';
    methods.textContent = 'Sources, mapping rules & all source values';
    el('mappingDetails').append(methods);
    el('geneList').replaceChildren();
    el('geneSelect').replaceChildren();
    const highest = records.length ? Math.max(...records.map((row) => row.enrichment)) : 1;
    for (const row of records) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gene-row';
      button.dataset.gene = row.gene;
      const evidence = this.ranking.genes[row.gene],
        rank = this.ranking.regions[this.regionName].top.findIndex((r) => r.gene === row.gene) + 1;
      button.setAttribute(
        'aria-label',
        `Rank ${rank}: ${row.gene}, ${row.enrichment.toFixed(2)} times regional enrichment, SFARI ${evidence.score}, select evidence and protein`,
      );
      button.innerHTML = `<span class="gene-row-top"><strong>${rank}. ${escape(row.gene)}</strong><span>${row.enrichment.toFixed(2)}× <small>enriched</small></span></span><span class="gene-row-sub">SFARI ${evidence.score} · ${evidence.score === 1 ? 'High Confidence' : 'Strong Candidate'}<br>${row.regionalMean.toFixed(2)} nTPM · ${escape(this.data.studies[region.dataset].label)}</span><span class="gene-row-bar" aria-hidden="true"><i style="width:${(row.enrichment / highest) * 100}%"></i></span>`;
      button.onclick = () => this.selectGene(row.gene);
      el('geneList').append(button);
      const option = document.createElement('option');
      option.value = row.gene;
      option.textContent = `${row.gene} · ${row.enrichment.toFixed(2)}× enrichment`;
      el('geneSelect').append(option);
    }
    const below = region?.records.filter((row) => !row.detected) || [];
    el('belowCutoff').hidden = true;
    el('belowCutoffSummary').textContent = `Below the RNA cutoff (${below.length})`;
    el('belowCutoffText').textContent =
      below.map((row) => row.gene + ' ' + row.nTPM.toFixed(1) + ' nTPM').join(' · ') +
      '. Below cutoff does not prove absence.';
    if (!records.length) {
      const p = document.createElement('p');
      p.className = 'gene-empty';
      p.textContent = region?.dataset
        ? this.category === 'all'
          ? 'No genes meet both the genetic-evidence and regional-enrichment rules here. A missing result does not imply no autism relevance.'
          : 'None of the top three candidates match this article network. Choose All networks to see the regional ranking.'
        : 'No regional measurements are mapped to this surface.';
      el('geneList').append(p);
      this.gene = '';
      el('geneMeta').textContent = 'No qualifying regional candidate. Choose another region.';
      el('geneEvidence').hidden = true;
      this.onSelect('');
    } else {
      if (!records.some((row) => row.gene === this.gene)) this.gene = records[0].gene;
      el('geneEvidence').hidden = false;
      el('geneList')
        .querySelectorAll('button')
        .forEach((button) =>
          button.setAttribute('aria-pressed', String(button.dataset.gene === this.gene)),
        );
      el('geneSelect').value = this.gene;
      this.onSelect(this.gene);
      this.renderEvidence();
    }
    el('explore').disabled = !records.length;
    el('proteinNav').disabled = !records.length;
    this.setLocked(this.locked);
  }
  renderEvidence() {
    const gene = this.data.genes[this.gene],
      record = this.currentRecord,
      region = this.region;
    if (!gene || !record) return;
    const data = this.data;
    const candidate = this.records.find((r) => r.gene === this.gene),
      genetic = this.ranking.genes[this.gene];
    el('geneEvidenceSummary').textContent = 'Details: ' + this.gene + ' sources and measurements';
    const rows = record.values
      .map((row) => `<tr><td>${escape(row.area)}</td><td>${row.nTPM.toFixed(1)}</td></tr>`)
      .join('');
    const networks = Object.entries(gene.pathways)
      .map(([key, evidence]) => {
        const source = evidence.referenceNumbers.length
          ? 'cited report' +
            (evidence.referenceNumbers.length > 1 ? 's' : '') +
            ' [' +
            evidence.referenceNumbers.join(', ') +
            ']'
          : '';
        const type = [evidence.stringAssociation ? 'STRING association ≥0.30' : '', source]
          .filter(Boolean)
          .join(' + ');
        return `<li><strong>${escape(data.categories[key])}</strong>: ${escape(type)}${evidence.bindingWithoutSignificantFoldChange ? '. CHD8 binding sites reported; expression fold change was not statistically significant.' : ''}</li>`;
      })
      .join('');
    const protein = gene.cortexProteinIHC.length
      ? '<table><thead><tr><th>Cortical cell type</th><th>IHC</th><th>Reliability</th></tr></thead><tbody>' +
        gene.cortexProteinIHC
          .map(
            (row) =>
              `<tr><td>${escape(row.cellType)}</td><td>${escape(row.level)}</td><td class="${row.reliability === 'Uncertain' ? 'uncertain' : ''}">${escape(row.reliability)}</td></tr>`,
          )
          .join('') +
        '</tbody></table>'
      : '<p>No cortical protein IHC annotation was available in the downloaded table. This does not establish absence.</p>';
    const top = gene.highestSampledBrainRNA;
    el('geneEvidenceBody').innerHTML =
      `<p><strong>${candidate.enrichment.toFixed(2)}× enrichment</strong> = ${candidate.regionalMean.toFixed(3)} ÷ ${candidate.otherAreaMean.toFixed(3)} nTPM. ${candidate.sourceAreaCount} mapped source area(s), compared with ${candidate.comparisonAreaCount} other areas in the same study.</p>
      <p>${escape(data.studies[region.dataset].label)} · ${escape(matchLabels[region.match])}</p>
      <table><thead><tr><th>Measured source area</th><th>nTPM</th></tr></thead><tbody>${rows}</tbody></table>
      <p><a href="${escape(gene.hpaUrl)}" target="_blank" rel="noreferrer">Human Protein Atlas: ${escape(this.gene)}</a></p>
      <p><strong>SFARI ${genetic.score}: ${genetic.score === 1 ? 'High Confidence' : 'Strong Candidate'}</strong> · ${genetic.reports} curated reports · snapshot ${escape(this.ranking.sfari.retrieved)}. <a href="${escape(genetic.url)}" target="_blank" rel="noreferrer">Genetic evidence</a></p>
      <details><summary>Protein and article-network evidence</summary>
      <p>${escape(gene.humanRegionalSpecificity)} · ${escape(gene.humanRegionalDistribution)}. ${escape(gene.brainExpressionCluster)}.</p>
      <p>Highest sampled brain RNA: ${escape(top.area)}, ${top.nTPM.toFixed(1)} nTPM. Separate GTEx broad cortex value: ${gene.gtexBrainRNA['cerebral cortex']?.toFixed(1) ?? 'unavailable'} nTPM.</p>
      <h4>Cerebral cortex protein staining</h4>${protein}<p><a href="${escape(gene.ihcUrl)}" target="_blank" rel="noreferrer">HPA staining and reliability</a></p>
      <h4>Arnett et al. (2021), Table 1</h4>${networks ? '<ul>' + networks + '</ul>' : '<p>No entry for this gene in Table 1.</p>'}
      </details><p><a href="methods.html#limitations">Methods, limitations and references</a> · <a href="assets/expression.json" download>Source data</a></p>`;
  }
}
