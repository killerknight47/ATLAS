import {
  ForgeDataSourceInput,
  VisualizationData,
  NormalizedEntity,
  NormalizedMetric,
  NormalizedRelationship,
  NormalizedTableData,
  NormalizedTableColumn,
  NormalizedTableRow,
  NormalizedMatrixData,
  NormalizedMatrixOption,
  SourceReference,
} from './types';

export interface ExtractedNumericalFact {
  entity: string;
  value: number;
  unit: string;
  raw: string;
  sourceExpert: string;
  sourceRef: SourceReference;
}

export class ForgeDataExtractor {
  /**
   * Extracts the strict Normalized Intermediate Representation (NIR) `VisualizationData`
   * from upstream specialist evidence with 100% provenance tracking.
   */
  public static extractNormalizedData(sourceOutputs: ForgeDataSourceInput[]): VisualizationData {
    const entities: NormalizedEntity[] = [];
    const metrics: NormalizedMetric[] = [];
    const relationships: NormalizedRelationship[] = [];
    const categoriesSet = new Set<string>();
    const unitsMap: Record<string, string> = {};
    const timestamps: Array<{ label: string; time: number | string; phase: string; sourceRef: SourceReference }> = [];
    const tables: NormalizedTableData[] = [];
    const matrices: NormalizedMatrixData[] = [];
    const budgetItems: Array<{ stage: string; value: number; unit: string; percentage?: number; sourceRef?: SourceReference }> = [];
    const sourceReferences: SourceReference[] = [];

    const entityMap = new Map<string, NormalizedEntity>();

    const getOrCreateEntity = (name: string, expertId: string, snippet: string, cat?: string): NormalizedEntity => {
      const cleanName = name.trim();
      const id = cleanName.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (entityMap.has(id)) {
        const existing = entityMap.get(id)!;
        if (cat && !existing.category) existing.category = cat;
        return existing;
      }
      const sourceRef: SourceReference = {
        expertId,
        fieldOrKey: `entity:${id}`,
        sourceTextSnippet: snippet,
      };
      const entity: NormalizedEntity = {
        id,
        name: cleanName,
        category: cat || 'general',
        sourceRef,
      };
      entityMap.set(id, entity);
      entities.push(entity);
      sourceReferences.push(sourceRef);
      return entity;
    };

    for (const src of sourceOutputs) {
      const expertId = src.expertId || 'expert';
      const expertName = src.expertName || expertId;

      // 1. Structured Data Dictionary
      if (src.data) {
        for (const [key, val] of Object.entries(src.data)) {
          if (typeof val === 'number') {
            const entity = getOrCreateEntity(key, expertId, `${key} = ${val}`);
            const unit = this.inferUnitFromKeyOrText(key, '');
            if (unit) unitsMap[key] = unit;
            const srcRef: SourceReference = {
              expertId,
              expertName,
              fieldOrKey: `data.${key}`,
              sourceTextSnippet: `${key} = ${val}`,
              verifiedValue: val,
            };
            metrics.push({
              id: `metric_${key}_${val}`,
              entityId: entity.id,
              entityName: entity.name,
              metricName: key,
              value: val,
              unit,
              sourceRef: srcRef,
            });
            sourceReferences.push(srcRef);
          } else if (typeof val === 'string') {
            const parsed = this.parseNumericString(val, key, expertId, expertName);
            if (parsed) {
              const entity = getOrCreateEntity(parsed.entity, expertId, parsed.raw);
              if (parsed.unit) unitsMap[parsed.entity] = parsed.unit;
              metrics.push({
                id: `metric_${entity.id}_${parsed.value}`,
                entityId: entity.id,
                entityName: entity.name,
                metricName: key,
                value: parsed.value,
                unit: parsed.unit,
                sourceRef: parsed.sourceRef,
              });
              sourceReferences.push(parsed.sourceRef);
            }
          }
        }
      }

      // 2. Structured Calculations
      if (src.calculations) {
        for (const calc of src.calculations) {
          const num = parseFloat(calc.evaluatedResult);
          if (!isNaN(num)) {
            const label = calc.expression || 'Calculation';
            const entity = getOrCreateEntity(label, expertId, `${calc.expression} = ${calc.evaluatedResult}`);
            const srcRef: SourceReference = {
              expertId,
              expertName,
              fieldOrKey: 'calculation',
              sourceTextSnippet: `${calc.expression} = ${calc.evaluatedResult}`,
              verifiedValue: num,
            };
            metrics.push({
              id: `calc_${entity.id}_${num}`,
              entityId: entity.id,
              entityName: entity.name,
              metricName: calc.expression,
              value: num,
              unit: '',
              sourceRef: srcRef,
            });
            sourceReferences.push(srcRef);
          }
        }
      }

      // 3. Structured Architecture (Nodes, Edges, Flows)
      if (src.architecture) {
        if (Array.isArray(src.architecture.nodes)) {
          for (const n of src.architecture.nodes) {
            if (n.id && n.label) {
              getOrCreateEntity(n.label, expertId, `Node: ${n.label} (${n.type || 'system'})`, n.type);
            }
          }
        }
        if (Array.isArray(src.architecture.edges)) {
          for (const e of src.architecture.edges) {
            if (e.from && e.to) {
              const fromEnt = getOrCreateEntity(e.from, expertId, `Edge from ${e.from}`);
              const toEnt = getOrCreateEntity(e.to, expertId, `Edge to ${e.to}`);
              const srcRef: SourceReference = {
                expertId,
                expertName,
                fieldOrKey: `edge:${fromEnt.id}->${toEnt.id}`,
                sourceTextSnippet: `${e.from} -> ${e.to} (${e.label || 'connected'})`,
              };
              relationships.push({
                id: `rel_${fromEnt.id}_${toEnt.id}`,
                fromEntityId: fromEnt.id,
                toEntityId: toEnt.id,
                fromLabel: fromEnt.name,
                toLabel: toEnt.name,
                type: (e.label as any) || 'flow',
                label: e.label || 'flow',
                sourceRef: srcRef,
              });
              sourceReferences.push(srcRef);
            }
          }
        }
        if (Array.isArray(src.architecture.flows)) {
          for (const flow of src.architecture.flows) {
            const parts = flow.split(/->|→/).map((p) => p.trim());
            for (let i = 0; i < parts.length - 1; i++) {
              const u = parts[i];
              const v = parts[i + 1];
              const fromEnt = getOrCreateEntity(u, expertId, `Flow step: ${u}`);
              const toEnt = getOrCreateEntity(v, expertId, `Flow step: ${v}`);
              const srcRef: SourceReference = {
                expertId,
                expertName,
                fieldOrKey: `flow:${fromEnt.id}->${toEnt.id}`,
                sourceTextSnippet: `${u} -> ${v}`,
              };
              if (!relationships.some((r) => r.fromEntityId === fromEnt.id && r.toEntityId === toEnt.id)) {
                relationships.push({
                  id: `flow_${fromEnt.id}_${toEnt.id}`,
                  fromEntityId: fromEnt.id,
                  toEntityId: toEnt.id,
                  fromLabel: fromEnt.name,
                  toLabel: toEnt.name,
                  type: 'flow',
                  label: 'transit',
                  sourceRef: srcRef,
                });
                sourceReferences.push(srcRef);
              }
            }
          }
        }
      }

      // 4. Structured Table Data
      if (src.table && Array.isArray(src.table.rows) && src.table.rows.length > 0) {
        const cols: NormalizedTableColumn[] = (src.table.columns || Object.keys(src.table.rows[0])).map((cKey) => {
          const firstVal = src.table!.rows![0][cKey];
          const isNum = typeof firstVal === 'number' || (!isNaN(parseFloat(firstVal)) && isFinite(firstVal));
          return {
            key: cKey,
            header: cKey.replace(/_/g, ' ').toUpperCase(),
            dataType: isNum ? 'number' : 'string',
            align: isNum ? 'right' : 'left',
          };
        });

        const rows: NormalizedTableRow[] = src.table.rows.map((r, rIdx) => {
          const entName = r.name || r.entity || r.title || r.option || r.candidate || `Row ${rIdx + 1}`;
          const ent = getOrCreateEntity(String(entName), expertId, JSON.stringify(r));
          const rowRefs: Record<string, SourceReference> = {};
          for (const [k, v] of Object.entries(r)) {
            const srcRef: SourceReference = {
              expertId,
              expertName,
              fieldOrKey: `table.row[${rIdx}].${k}`,
              sourceTextSnippet: `${ent.name} ${k}: ${v}`,
              verifiedValue: typeof v === 'number' ? v : String(v),
            };
            rowRefs[k] = srcRef;
            sourceReferences.push(srcRef);

            if (typeof v === 'number') {
              metrics.push({
                id: `tbl_metric_${ent.id}_${k}_${v}`,
                entityId: ent.id,
                entityName: ent.name,
                metricName: k,
                value: v,
                unit: '',
                sourceRef: srcRef,
              });
            } else if (typeof v === 'string') {
              const parsed = this.parseNumericString(v, k, expertId, expertName);
              if (parsed) {
                metrics.push({
                  id: `tbl_metric_${ent.id}_${k}_${parsed.value}`,
                  entityId: ent.id,
                  entityName: ent.name,
                  metricName: k,
                  value: parsed.value,
                  unit: parsed.unit,
                  sourceRef: srcRef,
                });
              }
            }
          }
          return {
            id: `row_${rIdx}_${ent.id}`,
            entityName: ent.name,
            cells: r,
            rank: r.rank !== undefined ? Number(r.rank) : undefined,
            sourceRefs: rowRefs,
          };
        });

        tables.push({
          title: src.headline || 'System Performance & Architecture Comparison',
          columns: cols,
          rows,
          totalRows: rows.length,
        });
      }

      // 5. Structured Decision/Trade-off Matrix
      if (src.matrix && Array.isArray(src.matrix.options) && src.matrix.options.length > 0) {
        const criteriaList = (src.matrix.criteria || []).map((c) => ({
          key: c.toLowerCase().replace(/[^a-z0-9]/g, '_'),
          label: c,
        }));
        const options: NormalizedMatrixOption[] = src.matrix.options.map((opt, oIdx) => {
          const ent = getOrCreateEntity(opt.name, expertId, `Matrix option: ${opt.name}`);
          const optRefs: Record<string, SourceReference> = {};
          const scores: Record<string, any> = opt.scores || {};
          for (const [sK, sV] of Object.entries(scores)) {
            const srcRef: SourceReference = {
              expertId,
              expertName,
              fieldOrKey: `matrix.option[${oIdx}].scores.${sK}`,
              sourceTextSnippet: `${opt.name} ${sK} = ${sV}`,
              verifiedValue: typeof sV === 'number' ? sV : String(sV),
            };
            optRefs[sK] = srcRef;
            sourceReferences.push(srcRef);

            if (typeof sV === 'number') {
              metrics.push({
                id: `matrix_metric_${ent.id}_${sK}_${sV}`,
                entityId: ent.id,
                entityName: ent.name,
                metricName: sK,
                value: sV,
                unit: '',
                sourceRef: srcRef,
              });
            } else if (typeof sV === 'string') {
              const parsed = this.parseNumericString(sV, sK, expertId, expertName);
              if (parsed) {
                metrics.push({
                  id: `matrix_metric_${ent.id}_${sK}_${parsed.value}`,
                  entityId: ent.id,
                  entityName: ent.name,
                  metricName: sK,
                  value: parsed.value,
                  unit: parsed.unit,
                  sourceRef: srcRef,
                });
              }
            }
          }
          return {
            id: `opt_${oIdx}_${opt.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
            name: opt.name,
            scores,
            pros: opt.pros || [],
            cons: opt.cons || [],
            sourceRefs: optRefs,
          };
        });

        matrices.push({
          title: src.headline || 'Architectural Trade-off & Decision Matrix',
          criteria: criteriaList,
          options,
          matrixType: 'decision',
        });
      }

      // 6. Text Prose / Claims Regex Extraction
      const textToScan = [
        ...(src.claims || []),
        src.content || '',
        src.headline || '',
      ].join('\n');

      if (textToScan) {
        // Latency budget stage pattern: Stage = Xms or Stage (Xms) - ONLY in budget context
        const isBudgetContext =
          textToScan.toLowerCase().includes('budget') ||
          textToScan.toLowerCase().includes('breakdown') ||
          textToScan.toLowerCase().includes('stage 1') ||
          textToScan.toLowerCase().includes('stage 2') ||
          textToScan.toLowerCase().includes('allocation');

        if (isBudgetContext) {
          const budgetRegex = /(?:stage\s*[0-9]*\s*[:\-]?\s*)?([A-Za-z0-9_\-\s]{2,25})\s*(?:=|\:|\(|\bis\b)\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|µs|us|s)\b/gi;
          let bMatch;
          while ((bMatch = budgetRegex.exec(textToScan)) !== null) {
            const stage = bMatch[1].replace(/^(stage\s*[0-9]*|phase\s*[0-9]*)\s*[:\-]?/i, '').trim();
            const val = parseFloat(bMatch[2]);
            const unit = bMatch[3] || 'ms';
            if (
              !isNaN(val) &&
              stage.length >= 2 &&
              !['total', 'overall', 'p99', 'p95', 'p50', 'sla', 'target', 'constraint'].includes(stage.toLowerCase()) &&
              !budgetItems.some((b) => b.stage.toLowerCase() === stage.toLowerCase() && b.value === val)
            ) {
              const srcRef: SourceReference = {
                expertId,
                expertName,
                fieldOrKey: `budget.${stage}`,
                sourceTextSnippet: bMatch[0],
                verifiedValue: val,
              };
              budgetItems.push({ stage, value: val, unit, sourceRef: srcRef });
              sourceReferences.push(srcRef);
            }
          }
        }

        // Generic Number Regex: Entity = Number Unit
        const numRegex = /([A-Za-z0-9_\-\s]{2,25})\s*(?:=|\:|\-\>|\bis\b|\bof\b)\s*([0-9]+(?:\.[0-9]+)?)\s*(ms|s|us|µs|%|ops|tps|events\/sec|mbps|gbps|tbps|kb|mb|gb|pb|req\/s|nodes|partitions|rps)?/gi;
        let match;
        while ((match = numRegex.exec(textToScan)) !== null) {
          const entityName = match[1].trim();
          const val = parseFloat(match[2]);
          const unit = match[3] || '';
          if (
            !isNaN(val) &&
            entityName.length > 1 &&
            !['the', 'and', 'with', 'for', 'about', 'over', 'under', 'tier', 'node', 'target', 'constraint'].includes(entityName.toLowerCase())
          ) {
            const entity = getOrCreateEntity(entityName, expertId, match[0]);
            if (unit) unitsMap[entityName] = unit;
            const srcRef: SourceReference = {
              expertId,
              expertName,
              fieldOrKey: `text.${entityName}`,
              sourceTextSnippet: match[0],
              verifiedValue: val,
            };
            if (!metrics.some((m) => m.entityId === entity.id && m.value === val && m.unit === unit)) {
              metrics.push({
                id: `metric_${entity.id}_${val}`,
                entityId: entity.id,
                entityName: entity.name,
                metricName: entityName,
                value: val,
                unit,
                sourceRef: srcRef,
              });
              sourceReferences.push(srcRef);
            }
          }
        }

        // Arrow Flow Regex: A -> B -> C
        const arrowRegex = /([A-Za-z0-9_\s]{2,30}(?:\s*(?:->|→)\s*[A-Za-z0-9_\s]{2,30})+)/g;
        let arrowMatch;
        while ((arrowMatch = arrowRegex.exec(textToScan)) !== null) {
          const chain = arrowMatch[1];
          const parts = chain.split(/->|→/).map((p) => p.trim()).filter((p) => p.length > 0);
          if (parts.length >= 2) {
            for (let i = 0; i < parts.length - 1; i++) {
              const u = parts[i];
              const v = parts[i + 1];
              const fromEnt = getOrCreateEntity(u, expertId, `Arrow flow: ${chain}`);
              const toEnt = getOrCreateEntity(v, expertId, `Arrow flow: ${chain}`);
              const srcRef: SourceReference = {
                expertId,
                expertName,
                fieldOrKey: `flow:${fromEnt.id}->${toEnt.id}`,
                sourceTextSnippet: `${u} -> ${v}`,
              };
              if (!relationships.some((r) => r.fromEntityId === fromEnt.id && r.toEntityId === toEnt.id)) {
                relationships.push({
                  id: `flow_${fromEnt.id}_${toEnt.id}`,
                  fromEntityId: fromEnt.id,
                  toEntityId: toEnt.id,
                  fromLabel: fromEnt.name,
                  toLabel: toEnt.name,
                  type: 'flow',
                  label: 'transit',
                  sourceRef: srcRef,
                });
                sourceReferences.push(srcRef);
              }
            }
          }
        }

        // Timeline / Milestone Regex: Milestone / Month / Step: Date / Action
        const timeRegex = /(?:milestone|phase|step|quarter|q[1-4]|month)\s*([0-9]+|[a-z0-9\-]+)\s*[:\-]\s*([A-Za-z0-9_\-\s]{3,40})/gi;
        let tMatch;
        while ((tMatch = timeRegex.exec(textToScan)) !== null) {
          const phase = tMatch[1].trim();
          const label = tMatch[0].trim();
          const srcRef: SourceReference = {
            expertId,
            expertName,
            fieldOrKey: `timeline.${phase}`,
            sourceTextSnippet: tMatch[0],
          };
          timestamps.push({
            label,
            time: phase,
            phase,
            sourceRef: srcRef,
          });
          sourceReferences.push(srcRef);
        }
      }
    }

    return {
      entities,
      metrics,
      relationships,
      categories: Array.from(categoriesSet),
      units: unitsMap,
      timestamps,
      tables,
      matrices,
      budgetItems: budgetItems.length > 0 ? budgetItems : undefined,
      sourceReferences,
      confidence: 1.0,
    };
  }

  /**
   * Legacy adapter for backward compatibility with existing tests and callers
   */
  public static extractVerifiedData(sourceOutputs: ForgeDataSourceInput[]): {
    numericalFacts: ExtractedNumericalFact[];
    nodes: Array<{ id: string; label: string; category?: string }>;
    edges: Array<{ from: string; to: string; label?: string; direction?: string }>;
    rawProseFacts: string[];
    normalized: VisualizationData;
  } {
    const normalized = this.extractNormalizedData(sourceOutputs);

    const numericalFacts: ExtractedNumericalFact[] = normalized.metrics.map((m) => ({
      entity: m.entityName,
      value: m.value,
      unit: m.unit,
      raw: `${m.entityName} = ${m.value}${m.unit ? ' ' + m.unit : ''}`,
      sourceExpert: m.sourceRef.expertId,
      sourceRef: m.sourceRef,
    }));

    if (normalized.budgetItems) {
      for (const b of normalized.budgetItems) {
        if (!numericalFacts.some((f) => f.entity.toLowerCase() === b.stage.toLowerCase() && f.value === b.value)) {
          numericalFacts.push({
            entity: b.stage,
            value: b.value,
            unit: b.unit,
            raw: `${b.stage} = ${b.value} ${b.unit}`,
            sourceExpert: b.sourceRef?.expertId || 'expert',
            sourceRef: b.sourceRef || { expertId: 'expert', fieldOrKey: 'budget', sourceTextSnippet: b.stage },
          });
        }
      }
    }

    const nodes = normalized.entities.map((e) => ({
      id: e.id,
      label: e.name,
      category: e.category,
    }));

    const edges = normalized.relationships.map((r) => ({
      from: r.fromLabel,
      to: r.toLabel,
      label: r.label,
      direction: 'forward',
    }));

    const rawProseFacts = sourceOutputs.map((s) => [s.headline, s.content, ...(s.claims || [])].filter(Boolean).join('\n'));

    return { numericalFacts, nodes, edges, rawProseFacts, normalized };
  }

  private static parseNumericString(
    valStr: string,
    key: string,
    expertId: string,
    expertName: string
  ): ExtractedNumericalFact | null {
    const match = valStr.match(/^([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z\/%]*)$/);
    if (match) {
      const val = parseFloat(match[1]);
      const unit = match[2] || '';
      return {
        entity: key,
        value: val,
        unit,
        raw: `${key} = ${valStr}`,
        sourceExpert: expertId,
        sourceRef: {
          expertId,
          expertName,
          fieldOrKey: `data.${key}`,
          sourceTextSnippet: `${key} = ${valStr}`,
          verifiedValue: val,
        },
      };
    }
    return null;
  }

  private static inferUnitFromKeyOrText(key: string, text: string): string {
    const lower = (key + ' ' + text).toLowerCase();
    if (lower.includes('latency') || lower.includes('ms') || lower.includes('time')) return 'ms';
    if (lower.includes('throughput') || lower.includes('ops') || lower.includes('tps') || lower.includes('rps')) return 'ops/s';
    if (lower.includes('bandwidth') || lower.includes('mbps')) return 'Mbps';
    if (lower.includes('rate') || lower.includes('percent') || lower.includes('%')) return '%';
    if (lower.includes('memory') || lower.includes('mb') || lower.includes('gb')) return 'MB';
    return '';
  }
}
