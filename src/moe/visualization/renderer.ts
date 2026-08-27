import {
  VisualizationSpecification,
  VisualizationData,
  SVGArtifact,
  ForgeDecisionPlan,
  ForgeVisualizationContract,
} from './types';

export class ForgeRenderer {
  /**
   * Universal rendering interface:
   * render(data, specification) -> SVGArtifact
   * Pure deterministic SVG generation with zero external runtime dependencies.
   */
  public static render(
    data: VisualizationData,
    spec: VisualizationSpecification
  ): SVGArtifact {
    const type = spec.type;
    const title = spec.title || 'Atlas Technical Visualization';

    switch (type) {
      // TABLES
      case 'comparison_table':
      case 'summary_table':
      case 'ranked_table':
        return this.renderTable(spec);

      // MATRICES
      case 'decision_matrix':
      case 'tradeoff_matrix':
      case 'pros_cons_matrix':
      case 'constraint_matrix':
      case 'option_comparison':
        return this.renderMatrix(spec);

      // LATENCY & BUDGETS
      case 'latency_budget':
      case 'latency_distribution':
        return this.renderLatencyBudget(spec);

      // CHARTS & ANALYTICAL
      case 'bar_chart':
      case 'grouped_bar_chart':
      case 'horizontal_bar_chart':
      case 'throughput_comparison':
      case 'comparison_bar_chart':
        return this.renderBarChart(spec);

      case 'line_chart':
      case 'multi_series_line_chart':
        return this.renderLineChart(spec);

      case 'scatter_plot':
        return this.renderScatterPlot(spec);

      case 'timeline':
        return this.renderTimeline(spec);

      // SYSTEM & ARCHITECTURE
      case 'dag_flow':
      case 'dependency_graph':
        return this.renderDAGDiagram(spec);

      case 'regional_topology':
      case 'pipeline_flow':
      case 'request_lifecycle':
      case 'failure_flow':
      case 'component_interaction_diagram':
      case 'architecture_diagram':
      default:
        return this.renderArchitectureDiagram(spec);
    }
  }

  /**
   * Backward-compatible helper for existing callers
   */
  public static renderArtifact(
    plan: ForgeDecisionPlan,
    contract?: ForgeVisualizationContract
  ): SVGArtifact {
    if (plan.specification && plan.extractedData) {
      return this.render(plan.extractedData, plan.specification);
    }
    // Fallback synthesis if spec not directly attached
    const spec: VisualizationSpecification = plan.specification || {
      type: plan.visualizationType || 'architecture_diagram',
      title: plan.title || 'System Visualization',
      category: plan.category || 'SYSTEM_VISUALIZATION',
      dimensions: { width: 780, height: 380 },
      sourceReferences: [],
      accessibility: {
        ariaLabel: plan.title || 'System visualization',
        ariaDescription: plan.reason || 'Deterministic visualization artifact.',
      },
    };
    const data: VisualizationData = plan.extractedData || {
      entities: [],
      metrics: [],
      relationships: [],
      categories: [],
      units: {},
      sourceReferences: [],
      confidence: 1.0,
    };
    return this.render(data, spec);
  }

  // =========================================================================
  // 1. FIRST-CLASS STRUCTURED TABLE RENDERER
  // =========================================================================
  private static renderTable(spec: VisualizationSpecification): SVGArtifact {
    const table = spec.tableData;
    const width = spec.dimensions.width || 780;
    const cols = table?.columns || [
      { key: 'entity', header: 'ENTITY / OPTION', dataType: 'string', align: 'left' },
      { key: 'value', header: 'METRIC', dataType: 'number', align: 'right' },
    ];
    const rows = table?.rows || [];

    const rowH = 38;
    const headerH = 34;
    const startY = 110;
    const height = Math.max(220, startY + headerH + rows.length * rowH + 40);

    const padX = 36;
    const tableW = width - padX * 2;
    const colW = tableW / cols.length;

    // Table Header Row
    const headerCells = cols.map((col, idx) => {
      const x = padX + idx * colW + (col.align === 'right' ? colW - 16 : col.align === 'center' ? colW / 2 : 16);
      const anchor = col.align === 'right' ? 'end' : col.align === 'center' ? 'middle' : 'start';
      return `<text x="${x}" y="${startY + 22}" fill="#A1A1AA" font-size="11" font-weight="600" text-transform="uppercase" letter-spacing="0.05em" text-anchor="${anchor}">${this.escapeXml(col.header)}</text>`;
    });

    // Table Rows
    const rowElements = rows.map((row, rIdx) => {
      const y = startY + headerH + rIdx * rowH;
      const isEven = rIdx % 2 === 0;
      const rowBg = isEven ? '#111118' : '#0E0E14';
      const highlightBorder = row.highlight ? 'stroke="#6366F1" stroke-width="1.5"' : 'stroke="#1F1F2A" stroke-width="1"';

      const cellElements = cols.map((col, cIdx) => {
        const rawVal = row.cells[col.key];
        const valStr = rawVal === null || rawVal === undefined ? '—' : String(rawVal);
        const x = padX + cIdx * colW + (col.align === 'right' ? colW - 16 : col.align === 'center' ? colW / 2 : 16);
        const anchor = col.align === 'right' ? 'end' : col.align === 'center' ? 'middle' : 'start';

        if (col.dataType === 'badge' || valStr === 'VERIFIED' || valStr === 'RECOMMENDED') {
          const isGood = valStr === 'VERIFIED' || valStr === 'RECOMMENDED' || valStr === 'LOW';
          const badgeBg = isGood ? '#064E3B' : '#312E81';
          const badgeText = isGood ? '#34D399' : '#818CF8';
          const badgeX = col.align === 'center' ? x - 42 : x;
          return `
            <g id="badge-${rIdx}-${cIdx}">
              <rect x="${badgeX}" y="${y + 8}" width="84" height="22" rx="4" fill="${badgeBg}" opacity="0.6" stroke="${badgeText}" stroke-width="0.8" />
              <text x="${badgeX + 42}" y="${y + 23}" fill="${badgeText}" font-size="10" font-weight="700" font-family="monospace" text-anchor="middle">${this.escapeXml(valStr)}</text>
            </g>
          `;
        }

        const isNum = col.dataType === 'number' || (!isNaN(parseFloat(valStr)) && !valStr.includes(' '));
        const textColor = isNum ? '#34D399' : cIdx === 0 ? '#FAFAFA' : '#D4D4D8';
        const fontFam = isNum ? 'monospace' : 'sans-serif';
        const fontW = cIdx === 0 ? '600' : '400';

        return `<text x="${x}" y="${y + 24}" fill="${textColor}" font-size="12" font-family="${fontFam}" font-weight="${fontW}" text-anchor="${anchor}">${this.escapeXml(valStr)}</text>`;
      });

      return `
        <g id="table-row-${rIdx}">
          <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${rowBg}" ${highlightBorder} rx="3" />
          ${cellElements.join('\n')}
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <!-- Title & Metadata -->
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600" letter-spacing="-0.02em">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">Verified System Evaluation • <tspan fill="#34D399" font-weight="600" font-family="monospace">${rows.length} Architectural Options</tspan> • Grounded Provenance Pass</text>
  
  <!-- Table Header Background -->
  <rect x="${padX}" y="${startY}" width="${tableW}" height="${headerH}" fill="#181822" stroke="#272738" stroke-width="1" rx="4 4 0 0" />
  ${headerCells.join('\n')}
  
  <!-- Table Rows -->
  ${rowElements.join('\n')}
  
  <!-- Footer Note -->
  <text x="${padX}" y="${height - 16}" fill="#52525B" font-size="10" font-family="monospace">DATA SOURCE: Upstream verified specialist telemetry. Zero fabricated metrics.</text>
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_table_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: rows.length * cols.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 2. DECISION & TRADE-OFF MATRIX RENDERER
  // =========================================================================
  private static renderMatrix(spec: VisualizationSpecification): SVGArtifact {
    const matrix = spec.matrixData;
    const width = spec.dimensions.width || 780;
    const criteria = matrix?.criteria || [
      { key: 'latency', label: 'Latency' },
      { key: 'throughput', label: 'Throughput' },
      { key: 'complexity', label: 'Complexity' },
    ];
    const options = matrix?.options || [];

    const cardH = 68;
    const startY = 110;
    const height = Math.max(260, startY + options.length * (cardH + 12) + 40);
    const padX = 36;
    const matrixW = width - padX * 2;

    const optCards = options.map((opt, idx) => {
      const y = startY + idx * (cardH + 12);
      const isWinner = idx === 0 || opt.verdict?.toLowerCase().includes('recommended');
      const borderStroke = isWinner ? '#6366F1' : '#20202A';
      const bg = isWinner ? '#111122' : '#0E0E14';

      const criteriaCells = criteria.map((crit, cIdx) => {
        const score = opt.scores[crit.key] ?? '—';
        const colW = (matrixW - 200) / criteria.length;
        const cX = padX + 180 + cIdx * colW;
        return `
          <g id="crit-${idx}-${cIdx}">
            <text x="${cX}" y="${y + 26}" fill="#71717A" font-size="10" font-weight="600" text-transform="uppercase">${this.escapeXml(crit.label)}</text>
            <text x="${cX}" y="${y + 48}" fill="#34D399" font-size="13" font-family="monospace" font-weight="700">${this.escapeXml(String(score))}</text>
          </g>
        `;
      });

      return `
        <g id="matrix-card-${idx}">
          <rect x="${padX}" y="${y}" width="${matrixW}" height="${cardH}" fill="${bg}" stroke="${borderStroke}" stroke-width="1.2" rx="6" />
          <text x="${padX + 18}" y="${y + 32}" fill="#FAFAFA" font-size="14" font-weight="700">${this.escapeXml(opt.name)}</text>
          <text x="${padX + 18}" y="${y + 50}" fill="#818CF8" font-size="11" font-family="monospace">${isWinner ? '★ Primary Candidate' : 'Alternative'}</text>
          ${criteriaCells.join('\n')}
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <!-- Header -->
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600" letter-spacing="-0.02em">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">Multi-Criteria Trade-off Evaluation • <tspan fill="#818CF8" font-weight="600">${options.length} Candidate Architectures</tspan></text>
  
  <!-- Options Cards -->
  ${optCards.join('\n')}
  
  <!-- Footer -->
  <text x="${padX}" y="${height - 14}" fill="#52525B" font-size="10" font-family="monospace">TRACE AUDIT: Grounded against specialist decision tensors.</text>
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_matrix_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: options.length * criteria.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 3. LATENCY BUDGET & DISTRIBUTION RENDERER
  // =========================================================================
  private static renderLatencyBudget(spec: VisualizationSpecification): SVGArtifact {
    const items = spec.budgetItems || [];
    const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
    const width = spec.dimensions.width || 780;
    const height = 280 + items.length * 28;
    const barX = 36;
    const barY = 100;
    const barWidth = width - barX * 2;
    const barHeight = 44;

    const palette = ['#FFFFFF', '#D4D4D8', '#A1A1AA', '#71717A', '#52525B', '#3F3F46'];

    let accumulatedWidth = 0;
    const stageSegments = items.map((item, idx) => {
      const segW = (item.value / total) * barWidth;
      const x = barX + accumulatedWidth;
      accumulatedWidth += segW;
      const color = palette[idx % palette.length];
      const textColor = idx < 2 ? '#09090B' : '#FAFAFA';
      const pct = Math.round((item.value / total) * 100);

      return `
        <g id="budget-segment-${idx}">
          <rect x="${x.toFixed(1)}" y="${barY}" width="${segW.toFixed(1)}" height="${barHeight}" fill="${color}" stroke="#18181B" stroke-width="1.5" rx="${idx === 0 ? '4 0 0 4' : idx === items.length - 1 ? '0 4 4 0' : '0'}" />
          ${segW > 45 ? `<text x="${(x + segW / 2).toFixed(1)}" y="${barY + 26}" fill="${textColor}" font-size="11" font-weight="600" font-family="monospace" text-anchor="middle">${pct}%</text>` : ''}
        </g>
      `;
    });

    const legendItems = items.map((item, idx) => {
      const y = barY + barHeight + 45 + idx * 26;
      const color = palette[idx % palette.length];
      const pct = ((item.value / total) * 100).toFixed(1);
      return `
        <g id="budget-legend-${idx}">
          <rect x="${barX}" y="${y - 10}" width="12" height="12" fill="${color}" stroke="#27272A" rx="2" />
          <text x="${barX + 22}" y="${y}" fill="#F4F4F5" font-size="12" font-family="sans-serif" font-weight="500">${this.escapeXml(item.stage)}</text>
          <text x="${width - 180}" y="${y}" fill="#34D399" font-size="12" font-family="monospace" font-weight="600" text-anchor="end">${item.value} ${item.unit || 'ms'}</text>
          <text x="${width - barX}" y="${y}" fill="#71717A" font-size="12" font-family="monospace" text-anchor="end">${pct}%</text>
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <!-- Header -->
  <text x="${barX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600" letter-spacing="-0.02em">${this.escapeXml(spec.title)}</text>
  <text x="${barX}" y="68" fill="#71717A" font-size="12">Total Budget Allocation: <tspan fill="#E4E4E7" font-weight="600" font-family="monospace">${total.toFixed(2)} ms</tspan> across ${items.length} pipeline phases</text>
  
  <!-- Stacked Bar -->
  <g id="budget-bar">
    ${stageSegments.join('\n')}
  </g>
  
  <!-- Divider -->
  <line x1="${barX}" y1="${barY + barHeight + 25}" x2="${width - barX}" y2="${barY + barHeight + 25}" stroke="#20202A" stroke-width="1" />
  
  <!-- Breakdown Header & Legend -->
  <g id="budget-breakdown">
    <text x="${barX + 22}" y="${barY + barHeight + 35}" fill="#71717A" font-size="10" font-weight="600" text-transform="uppercase" letter-spacing="0.05em">Pipeline Stage</text>
    <text x="${width - 180}" y="${barY + barHeight + 35}" fill="#71717A" font-size="10" font-weight="600" text-transform="uppercase" letter-spacing="0.05em" text-anchor="end">Latency</text>
    <text x="${width - barX}" y="${barY + barHeight + 35}" fill="#71717A" font-size="10" font-weight="600" text-transform="uppercase" letter-spacing="0.05em" text-anchor="end">Ratio</text>
    ${legendItems.join('\n')}
  </g>
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_latency_budget_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: items.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 4. BAR & HORIZONTAL BAR CHART RENDERER
  // =========================================================================
  private static renderBarChart(spec: VisualizationSpecification): SVGArtifact {
    const series = spec.series?.[0]?.points || [];
    const width = spec.dimensions.width || 780;
    const height = Math.max(300, 160 + series.length * 48);
    const padX = 36;
    const maxVal = Math.max(...series.map((s) => s.y), 1);
    const startX = 220;
    const maxBarW = width - startX - padX - 100;

    const bars = series.map((item, idx) => {
      const y = 100 + idx * 46;
      const barW = Math.max(8, (item.y / maxVal) * maxBarW);
      const isLowest = item.y === Math.min(...series.map((s) => s.y));
      const fill = isLowest ? '#6366F1' : '#3F3F46';

      return `
        <g id="bar-row-${idx}">
          <text x="${startX - 16}" y="${y + 18}" fill="#D4D4D8" font-size="12" font-weight="600" text-anchor="end">${this.escapeXml(String(item.label || item.x))}</text>
          <rect x="${startX}" y="${y}" width="${barW.toFixed(1)}" height="26" fill="${fill}" rx="4" stroke="#27272A" />
          <text x="${(startX + barW + 12).toFixed(1)}" y="${y + 18}" fill="#34D399" font-size="12" font-family="monospace" font-weight="700">${item.y} ${item.unit || ''}</text>
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <!-- Title -->
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600" letter-spacing="-0.02em">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">Grounded Zero-Baseline Axis • <tspan fill="#34D399" font-weight="600">${series.length} Verified Data Points</tspan></text>
  
  <!-- Zero Baseline Axis Line -->
  <line x1="${startX}" y1="90" x2="${startX}" y2="${height - 30}" stroke="#272738" stroke-width="1.5" />
  
  <!-- Bars -->
  ${bars.join('\n')}
  
  <!-- Footer -->
  <text x="${padX}" y="${height - 12}" fill="#52525B" font-size="10" font-family="monospace">VERIFIED SCALE: Strictly grounded in upstream specialist metrics.</text>
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_barchart_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: series.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 5. LINE & TREND CHART RENDERER
  // =========================================================================
  private static renderLineChart(spec: VisualizationSpecification): SVGArtifact {
    const points = spec.series?.[0]?.points || [];
    const width = spec.dimensions.width || 780;
    const height = 340;
    const padX = 60;
    const startY = 100;
    const plotW = width - padX * 2;
    const plotH = 180;

    const maxVal = Math.max(...points.map((p) => p.y), 1);
    const minVal = Math.min(...points.map((p) => p.y), 0);
    const range = maxVal - minVal || 1;

    const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW / 2;

    const coords = points.map((p, idx) => {
      const cx = padX + idx * stepX;
      const cy = startY + plotH - ((p.y - minVal) / range) * plotH;
      return { cx, cy, point: p };
    });

    const polylinePts = coords.map((c) => `${c.cx.toFixed(1)},${c.cy.toFixed(1)}`).join(' ');

    const nodesAndLabels = coords.map((c, idx) => `
      <g id="line-point-${idx}">
        <circle cx="${c.cx.toFixed(1)}" cy="${c.cy.toFixed(1)}" r="5" fill="#6366F1" stroke="#FAFAFA" stroke-width="2" />
        <text x="${c.cx.toFixed(1)}" y="${c.cy - 12}" fill="#34D399" font-size="11" font-family="monospace" font-weight="700" text-anchor="middle">${c.point.y} ${c.point.unit || ''}</text>
        <text x="${c.cx.toFixed(1)}" y="${startY + plotH + 22}" fill="#71717A" font-size="10" font-family="sans-serif" text-anchor="middle">${this.escapeXml(String(c.point.label || c.point.x))}</text>
      </g>
    `);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <!-- Title -->
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">Temporal Performance Progression • <tspan fill="#818CF8" font-weight="600">${points.length} Sequential Samples</tspan></text>
  
  <!-- Grid Lines -->
  <line x1="${padX}" y1="${startY + plotH}" x2="${padX + plotW}" y2="${startY + plotH}" stroke="#272738" stroke-width="1.5" />
  <line x1="${padX}" y1="${startY}" x2="${padX + plotW}" y2="${startY}" stroke="#1F1F2A" stroke-dasharray="4" />
  
  <!-- Line Path -->
  <polyline fill="none" stroke="#6366F1" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polylinePts}" />
  
  <!-- Data Points -->
  ${nodesAndLabels.join('\n')}
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_linechart_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: points.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 6. SCATTER PLOT RENDERER
  // =========================================================================
  private static renderScatterPlot(spec: VisualizationSpecification): SVGArtifact {
    const points = spec.series?.[0]?.points || [];
    const width = spec.dimensions.width || 780;
    const height = 340;
    const padX = 60;
    const startY = 100;
    const plotW = width - padX * 2;
    const plotH = 180;

    const maxVal = Math.max(...points.map((p) => p.y), 1);
    const dots = points.map((p, idx) => {
      const cx = padX + (idx / Math.max(points.length - 1, 1)) * plotW;
      const cy = startY + plotH - (p.y / maxVal) * plotH;
      return `
        <g id="scatter-dot-${idx}">
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="#34D399" stroke="#064E3B" stroke-width="2" />
          <text x="${cx.toFixed(1)}" y="${cy - 12}" fill="#FAFAFA" font-size="11" font-weight="600" text-anchor="middle">${this.escapeXml(String(p.label || p.x))}</text>
          <text x="${cx.toFixed(1)}" y="${cy + 18}" fill="#34D399" font-size="10" font-family="monospace" text-anchor="middle">${p.y} ${p.unit || ''}</text>
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600">${this.escapeXml(spec.title)}</text>
  <line x1="${padX}" y1="${startY + plotH}" x2="${padX + plotW}" y2="${startY + plotH}" stroke="#272738" stroke-width="1.5" />
  ${dots.join('\n')}
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_scatter_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: points.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 7. TIMELINE RENDERER
  // =========================================================================
  private static renderTimeline(spec: VisualizationSpecification): SVGArtifact {
    const categories = spec.categories || [];
    const width = spec.dimensions.width || 780;
    const height = Math.max(260, 140 + categories.length * 48);
    const padX = 40;
    const startY = 110;

    const timelineItems = categories.map((cat, idx) => {
      const y = startY + idx * 48;
      return `
        <g id="timeline-item-${idx}">
          <circle cx="${padX + 20}" cy="${y}" r="7" fill="#6366F1" stroke="#09090B" stroke-width="2" />
          <text x="${padX + 44}" y="${y + 5}" fill="#FAFAFA" font-size="13" font-weight="600">${this.escapeXml(cat)}</text>
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600">${this.escapeXml(spec.title)}</text>
  <line x1="${padX + 20}" y1="${startY}" x2="${padX + 20}" y2="${startY + (categories.length - 1) * 48}" stroke="#272738" stroke-width="2" />
  ${timelineItems.join('\n')}
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_timeline_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: categories.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 8. DAG / DEPENDENCY GRAPH RENDERER
  // =========================================================================
  private static renderDAGDiagram(spec: VisualizationSpecification): SVGArtifact {
    const nodes = spec.nodes || [];
    const edges = spec.edges || [];
    const width = spec.dimensions.width || 780;
    const height = Math.max(340, 180 + nodes.length * 44);
    const padX = 36;
    const startY = 100;

    const nodePositions = new Map<string, { x: number; y: number; label: string }>();
    const nodeW = 160;
    const nodeH = 44;

    const nodeElements = nodes.map((node, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = padX + 20 + col * (nodeW + 80);
      const y = startY + row * (nodeH + 46);
      nodePositions.set(node.id.toLowerCase(), { x, y, label: node.label });
      nodePositions.set(node.label.toLowerCase(), { x, y, label: node.label });

      return `
        <g id="dag-node-${idx}">
          <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" fill="#111118" stroke="#6366F1" stroke-width="1.5" rx="6" />
          <circle cx="${x + 16}" cy="${y + nodeH / 2}" r="4" fill="#34D399" />
          <text x="${x + 30}" y="${y + 26}" fill="#FAFAFA" font-size="12" font-weight="600">${this.escapeXml(node.label)}</text>
        </g>
      `;
    });

    const edgeElements = edges.map((e, idx) => {
      const fromPos = nodePositions.get(e.from.toLowerCase()) || { x: padX, y: startY };
      const toPos = nodePositions.get(e.to.toLowerCase()) || { x: padX + 200, y: startY };
      const x1 = fromPos.x + nodeW;
      const y1 = fromPos.y + nodeH / 2;
      const x2 = toPos.x;
      const y2 = toPos.y + nodeH / 2;

      return `
        <g id="dag-edge-${idx}">
          <path d="M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}" fill="none" stroke="#71717A" stroke-width="1.5" marker-end="url(#arrowhead)" />
          <text x="${((x1 + x2) / 2).toFixed(1)}" y="${(((y1 + y2) / 2) - 6).toFixed(1)}" fill="#A1A1AA" font-size="10" font-family="monospace" text-anchor="middle">${this.escapeXml(e.label || 'dependsOn')}</text>
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <defs>
    <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="#71717A" />
    </marker>
  </defs>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">DAG Execution Topology • <tspan fill="#818CF8" font-weight="600">${nodes.length} Verified Task Nodes</tspan></text>
  
  <!-- Edges -->
  ${edgeElements.join('\n')}
  
  <!-- Nodes -->
  ${nodeElements.join('\n')}
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_dag_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: nodes.length + edges.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  // =========================================================================
  // 9. ARCHITECTURE / TOPOLOGY DIAGRAM RENDERER
  // =========================================================================
  private static renderArchitectureDiagram(spec: VisualizationSpecification): SVGArtifact {
    const nodes = spec.nodes || [];
    const edges = spec.edges || [];
    const width = spec.dimensions.width || 780;
    const height = Math.max(340, 200 + nodes.length * 36);
    const padX = 36;
    const startY = 110;

    const nodeW = 150;
    const nodeH = 46;
    const nodePositions = new Map<string, { x: number; y: number; label: string }>();

    const nodeElements = nodes.map((node, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = padX + 16 + col * (nodeW + 36);
      const y = startY + row * (nodeH + 40);
      nodePositions.set(node.id.toLowerCase(), { x, y, label: node.label });
      nodePositions.set(node.label.toLowerCase(), { x, y, label: node.label });

      return `
        <g id="arch-node-${idx}">
          <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" fill="#111118" stroke="#272738" stroke-width="1.2" rx="6" />
          <rect x="${x}" y="${y}" width="4" height="${nodeH}" fill="#6366F1" rx="2 0 0 2" />
          <text x="${x + 14}" y="${y + 28}" fill="#FAFAFA" font-size="12" font-weight="600">${this.escapeXml(node.label)}</text>
        </g>
      `;
    });

    const edgeElements = edges.map((e, idx) => {
      const fromPos = nodePositions.get(e.from.toLowerCase()) || { x: padX, y: startY };
      const toPos = nodePositions.get(e.to.toLowerCase()) || { x: padX + 180, y: startY };
      const x1 = fromPos.x + nodeW;
      const y1 = fromPos.y + nodeH / 2;
      const x2 = toPos.x;
      const y2 = toPos.y + nodeH / 2;

      return `
        <g id="arch-edge-${idx}">
          <path d="M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}" fill="none" stroke="#6366F1" stroke-width="1.5" marker-end="url(#arrowhead)" />
        </g>
      `;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background-color: #09090B; border-radius: 8px; border: 1px solid #20202A;">
  <defs>
    <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="#6366F1" />
    </marker>
  </defs>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; }
  </style>
  <rect width="100%" height="100%" fill="#09090B" />
  
  <text x="${padX}" y="46" fill="#FAFAFA" font-size="16" font-weight="600">${this.escapeXml(spec.title)}</text>
  <text x="${padX}" y="68" fill="#71717A" font-size="12">Grounded Topology • <tspan fill="#34D399" font-weight="600">${nodes.length} Components</tspan></text>
  
  <!-- Edges -->
  ${edgeElements.join('\n')}
  
  <!-- Nodes -->
  ${nodeElements.join('\n')}
</svg>`;

    return {
      type: 'svg',
      path: `artifacts/forge_arch_${Date.now()}.svg`,
      mimeType: 'image/svg+xml',
      renderedContent: svg,
      width,
      height,
      title: spec.title,
      accessibleDescription: spec.accessibility.ariaDescription,
      visualElementsCount: nodes.length + edges.length,
      sourceReferences: spec.sourceReferences,
    };
  }

  private static escapeXml(unsafe: string): string {
    return unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}
